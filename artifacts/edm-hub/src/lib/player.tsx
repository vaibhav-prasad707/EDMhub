import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetSpotifyStatusQueryKey,
  getListRecentListensQueryKey,
  recordListen,
  getSpotifyAccessToken,
  getSpotifyAuthorizeUrl,
  useDisconnectSpotify,
  useGetSpotifyStatus,
  type Track,
} from '@workspace/api-client-react';
import { loadSpotifySdk, type SpotifyPlayer, type SpotifyPlayerState } from '@/lib/spotify-sdk';

type SpotifyConnection = {
  connected: boolean; // the user has linked a Spotify account
  ready: boolean; // the in-browser Spotify device is up
  busy: boolean;
  connect: () => void;
  disconnect: () => void;
};

type PlayerState = {
  current: Track | null;
  playing: boolean;
  loading: boolean;
  error: string | null;
  currentTime: number;
  duration: number;
  volume: number;
  spotify: SpotifyConnection;
  canPlay: (track: Track) => boolean;
  playTrack: (track: Track, queue?: Track[]) => void;
  toggle: () => void;
  seek: (fraction: number) => void;
  setVolume: (volume: number) => void;
  next: () => void;
  previous: () => void;
  userQueue: Track[]; // explicit "up next" list; always plays before the surrounding list
  playNext: (track: Track) => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  playFromQueue: (index: number) => void;
  autoDj: boolean; // fade each track out and the next one in, starting the next before the old one ends
  setAutoDj: (on: boolean) => void;
  fadeSeconds: number;
  setFadeSeconds: (seconds: number) => void;
};

const PlayerContext = createContext<PlayerState | null>(null);

export function usePlayer(): PlayerState {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}

// Spotify access tokens last an hour; keep one and refresh a minute early.
let cachedToken: { value: string; expiresAt: number } | null = null;
async function spotifyToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt - Date.now() > 60_000) return cachedToken.value;
  const t = await getSpotifyAccessToken();
  cachedToken = { value: t.accessToken, expiresAt: Date.now() + t.expiresIn * 1000 };
  return t.accessToken;
}

const AUTO_DJ_KEY = 'edmhub.autoDj';
const FADE_KEY = 'edmhub.fadeSeconds';
const DEFAULT_FADE = 6;

function readStored<T>(key: string, fallback: T, parse: (raw: string) => T | null): T {
  try {
    const raw = window.localStorage.getItem(key);
    const v = raw === null ? null : parse(raw);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const spotifyRef = useRef<SpotifyPlayer | null>(null);
  const deviceRef = useRef<string | null>(null);
  const engineRef = useRef<'preview' | 'spotify'>('preview');
  const queueRef = useRef<Track[]>([]);
  const userQueueRef = useRef<Track[]>([]);
  const historyRef = useRef<Track[]>([]); // tracks played before the current one, most recent last
  const timeRef = useRef(0);
  const currentRef = useRef<Track | null>(null);
  const volumeRef = useRef(0.8);
  const spotifyClock = useRef({ position: 0, at: 0, paused: true });
  const endedHandled = useRef(false);
  const durationRef = useRef(0);
  const gainRef = useRef(1); // Auto-DJ fade multiplier, applied on top of the user's volume
  const djAdvanced = useRef(false); // the current track has already handed over to the next one
  const autoDjRef = useRef(false);
  const fadeRef = useRef(DEFAULT_FADE);

  const [current, setCurrent] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [userQueue, setUserQueueState] = useState<Track[]>([]);
  const [sdkReady, setSdkReady] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [autoDj, setAutoDjState] = useState(() => readStored(AUTO_DJ_KEY, false, r => r === '1'));
  const [fadeSeconds, setFadeSecondsState] = useState(() =>
    readStored(FADE_KEY, DEFAULT_FADE, r => { const n = Number(r); return Number.isFinite(n) && n >= 2 && n <= 12 ? n : null; }));
  autoDjRef.current = autoDj;
  fadeRef.current = fadeSeconds;

  const status = useGetSpotifyStatus({ query: { queryKey: getGetSpotifyStatusQueryKey(), staleTime: 60_000 } });
  const connected = status.data?.connected ?? false;
  const disconnectMutation = useDisconnectSpotify();

  const canPlay = useCallback(
    (track: Track) => Boolean(track.previewUrl) || Boolean(track.spotifyUri && sdkReady),
    [sdkReady],
  );

  const stopPreview = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) audio.pause();
  }, []);

  const startPreview = useCallback((track: Track): boolean => {
    const audio = audioRef.current;
    if (!audio || !track.previewUrl) return false;
    engineRef.current = 'preview';
    currentRef.current = track;
    setCurrent(track);
    setCurrentTime(0);
    setDuration(0);
    setLoading(true);
    audio.src = track.previewUrl;
    audio.play().catch(err => {
      if (err?.name === 'AbortError') return; // superseded by a newer track
      setLoading(false);
      setPlaying(false);
      setError('Could not play this track');
    });
    return true;
  }, []);

  const startSpotify = useCallback(async (track: Track): Promise<boolean> => {
    const player = spotifyRef.current;
    const device = deviceRef.current;
    if (!player || !device || !track.spotifyUri) return false;
    stopPreview();
    engineRef.current = 'spotify';
    currentRef.current = track;
    endedHandled.current = false;
    setCurrent(track);
    setCurrentTime(0);
    setDuration(0);
    setLoading(true);
    try {
      const token = await spotifyToken();
      const res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(device)}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uris: [track.spotifyUri] }),
      });
      if (!res.ok) throw new Error(`Spotify returned ${res.status}`);
      return true;
    } catch {
      setLoading(false);
      return false;
    }
  }, [stopPreview]);

  // Fire-and-forget: a failed log must never get in the way of playback.
  const logListen = useCallback((track: Track) => {
    recordListen({ trackId: track.id })
      .then(() => qc.invalidateQueries({ queryKey: getListRecentListensQueryKey() }))
      .catch(() => {});
  }, [qc]);

  const start = useCallback(async (track: Track, opts?: { back?: boolean }) => {
    setError(null);
    djAdvanced.current = false;
    if (autoDjRef.current) { gainRef.current = 0; applyVolumeRef.current(); } // the new track fades in from silence
    const prev = currentRef.current;
    if (!opts?.back && prev && prev.id !== track.id) historyRef.current = [...historyRef.current.slice(-49), prev];
    if (track.spotifyUri && sdkReady) {
      if (await startSpotify(track)) { logListen(track); return; }
      // Spotify refused (account not allowlisted, no Premium, ...): fall back to the preview clip.
      if (startPreview(track)) { logListen(track); setError('Spotify playback unavailable, playing a preview'); return; }
      setError('Spotify playback failed for this account');
      return;
    }
    if (startPreview(track)) logListen(track);
    else setError('No audio available for this track');
  }, [sdkReady, startPreview, startSpotify, logListen]);

  const setUserQueue = useCallback((q: Track[]) => {
    userQueueRef.current = q;
    setUserQueueState(q);
  }, []);

  const next = useCallback(() => {
    // Anything the user queued up goes first, then we fall back to the list being played.
    const [upNext, ...rest] = userQueueRef.current;
    if (upNext) { setUserQueue(rest); void start(upNext); return; }
    const queue = queueRef.current;
    const idx = queue.findIndex(t => t.id === currentRef.current?.id);
    if (idx >= 0 && queue.length > 1) void start(queue[(idx + 1) % queue.length]);
  }, [start, setUserQueue]);

  const previous = useCallback(() => {
    // Like most players: past the first few seconds, "previous" restarts the song instead.
    if (currentRef.current && timeRef.current > 3) { seekRef.current(0); return; }
    const prev = historyRef.current.pop();
    if (prev) void start(prev, { back: true });
    else if (currentRef.current) seekRef.current(0);
  }, [start]);

  // `next` changes whenever Spotify becomes ready (it depends on `start`, which depends on `sdkReady`).
  // The two engine effects below must not re-run for that, or they would tear down the audio element
  // and the Spotify player mid-song, so they call it through a ref instead.
  const seekRef = useRef<(f: number) => void>(() => {});
  const applyVolumeRef = useRef<() => void>(() => {});
  const nextRef = useRef(next);
  useEffect(() => { nextRef.current = next; }, [next]);

  // Preview engine: a plain <audio> element.
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'none';
    audio.volume = volumeRef.current;
    audioRef.current = audio;
    const isActive = () => engineRef.current === 'preview';
    const on = {
      play: () => isActive() && setPlaying(true),
      pause: () => isActive() && setPlaying(false),
      playing: () => isActive() && setLoading(false),
      waiting: () => isActive() && setLoading(true),
      timeupdate: () => isActive() && setCurrentTime(audio.currentTime),
      loadedmetadata: () => isActive() && setDuration(Number.isFinite(audio.duration) ? audio.duration : 0),
      ended: () => { if (!isActive()) return; setPlaying(false); nextRef.current(); },
      error: () => {
        if (!isActive() || !audio.getAttribute('src')) return;
        setLoading(false);
        setPlaying(false);
        setError('Audio failed to load');
      },
    };
    Object.entries(on).forEach(([event, fn]) => audio.addEventListener(event, fn));
    return () => {
      Object.entries(on).forEach(([event, fn]) => audio.removeEventListener(event, fn));
      audio.pause();
      audio.removeAttribute('src');
    };
  }, []);

  // Spotify engine: the Web Playback SDK, only for users who linked an account.
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    let player: SpotifyPlayer | null = null;
    loadSpotifySdk().then(() => {
      if (cancelled || !window.Spotify) return;
      player = new window.Spotify.Player({
        name: 'EDM Hub',
        volume: volumeRef.current,
        getOAuthToken: cb => { spotifyToken().then(cb).catch(() => setError('Spotify session expired, reconnect')); },
      });
      player.addListener('ready', ({ device_id }: { device_id: string }) => { deviceRef.current = device_id; setSdkReady(true); });
      player.addListener('not_ready', () => { deviceRef.current = null; setSdkReady(false); });
      const fail = (msg: string) => () => { setSdkReady(false); setError(msg); };
      player.addListener('initialization_error', fail('This browser cannot play Spotify tracks'));
      player.addListener('authentication_error', fail('Spotify login failed, reconnect'));
      player.addListener('account_error', fail('Spotify Premium is required for full tracks'));
      player.addListener('playback_error', () => {
        // Spotify accepted the request but could not play this track (region, licensing, ...).
        const t = currentRef.current;
        if (t && startPreview(t)) setError('Spotify could not play this track, playing a preview');
        else setError('Spotify could not play this track');
      });
      player.addListener('player_state_changed', (state: SpotifyPlayerState | null) => {
        if (!state || engineRef.current !== 'spotify') return;
        spotifyClock.current = { position: state.position, at: Date.now(), paused: state.paused };
        setCurrentTime(state.position / 1000);
        setDuration(state.duration / 1000);
        setPlaying(!state.paused);
        setLoading(false);
        // The SDK has no "ended" event: a finished track shows up as paused at 0 with itself in history.
        const uri = currentRef.current?.spotifyUri;
        if (state.paused && state.position === 0 && uri && state.track_window.previous_tracks.some(t => t.uri === uri) && !endedHandled.current) {
          endedHandled.current = true;
          nextRef.current();
        }
      });
      spotifyRef.current = player;
      void player.connect();
    }).catch(() => setError('Could not load the Spotify player'));
    return () => {
      cancelled = true;
      player?.disconnect();
      spotifyRef.current = null;
      deviceRef.current = null;
      setSdkReady(false);
    };
  }, [connected, startPreview]);

  // The SDK only reports state on changes, so advance the progress bar locally while playing.
  useEffect(() => {
    if (!playing || engineRef.current !== 'spotify') return;
    const id = window.setInterval(() => {
      const c = spotifyClock.current;
      if (!c.paused) setCurrentTime((c.position + (Date.now() - c.at)) / 1000);
    }, 500);
    return () => window.clearInterval(id);
  }, [playing]);

  const playTrack = useCallback((track: Track, queue?: Track[]) => {
    if (queue) queueRef.current = queue.filter(canPlay);
    else if (!queueRef.current.some(t => t.id === track.id)) queueRef.current = [track];
    // Clicking the track that is already loaded toggles it instead of restarting.
    if (currentRef.current?.id === track.id && (engineRef.current === 'spotify' || audioRef.current?.src)) {
      if (engineRef.current === 'spotify') void spotifyRef.current?.togglePlay();
      else {
        const audio = audioRef.current!;
        if (audio.paused) audio.play().catch(() => setError('Could not play this track'));
        else audio.pause();
      }
      return;
    }
    void spotifyRef.current?.activateElement(); // must run inside the click that starts playback
    void start(track);
  }, [canPlay, start]);

  const playNext = useCallback((track: Track) => {
    if (!canPlay(track)) return;
    setUserQueue([track, ...userQueueRef.current]);
  }, [canPlay, setUserQueue]);

  const addToQueue = useCallback((track: Track) => {
    if (!canPlay(track)) return;
    setUserQueue([...userQueueRef.current, track]);
  }, [canPlay, setUserQueue]);

  const removeFromQueue = useCallback((index: number) => {
    setUserQueue(userQueueRef.current.filter((_, i) => i !== index));
  }, [setUserQueue]);

  const clearQueue = useCallback(() => setUserQueue([]), [setUserQueue]);

  const playFromQueue = useCallback((index: number) => {
    const track = userQueueRef.current[index];
    if (!track) return;
    setUserQueue(userQueueRef.current.slice(index + 1));
    void spotifyRef.current?.activateElement();
    void start(track);
  }, [setUserQueue, start]);

  const toggle = useCallback(() => {
    if (!currentRef.current) return;
    if (engineRef.current === 'spotify') { void spotifyRef.current?.togglePlay(); return; }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(() => setError('Could not play this track'));
    else audio.pause();
  }, []);

  const seek = useCallback((fraction: number) => {
    const f = Math.min(Math.max(fraction, 0), 1);
    if (engineRef.current === 'spotify') {
      if (duration > 0) void spotifyRef.current?.seek(Math.round(f * duration * 1000));
      return;
    }
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration)) audio.currentTime = f * audio.duration;
  }, [duration]);

  useEffect(() => { seekRef.current = seek; }, [seek]);
  useEffect(() => { timeRef.current = currentTime; }, [currentTime]);

  // Both engines get the user's volume scaled by the Auto-DJ fade.
  const applyVolume = useCallback(() => {
    const v = volumeRef.current * gainRef.current;
    if (audioRef.current) audioRef.current.volume = v;
    void spotifyRef.current?.setVolume(v);
  }, []);
  useEffect(() => { applyVolumeRef.current = applyVolume; }, [applyVolume]);

  const setVolume = useCallback((value: number) => {
    const v = Math.min(Math.max(value, 0), 1);
    volumeRef.current = v;
    applyVolume();
    setVolumeState(v);
  }, [applyVolume]);

  const setAutoDj = useCallback((on: boolean) => {
    setAutoDjState(on);
    try { window.localStorage.setItem(AUTO_DJ_KEY, on ? '1' : '0'); } catch { /* storage unavailable */ }
  }, []);

  const setFadeSeconds = useCallback((seconds: number) => {
    const n = Math.min(Math.max(Math.round(seconds), 2), 12);
    setFadeSecondsState(n);
    try { window.localStorage.setItem(FADE_KEY, String(n)); } catch { /* storage unavailable */ }
  }, []);

  useEffect(() => { durationRef.current = duration; }, [duration]);

  // Auto-DJ: fade the track in over its first seconds and out over its last, and hand over to the next
  // track just before the end so there is no dead air. Spotify only streams to one device at a time, so
  // this is a dip transition (out, then in), not an overlapping crossfade.
  useEffect(() => {
    if (!autoDj) { gainRef.current = 1; applyVolume(); return; }
    const id = window.setInterval(() => {
      if (!currentRef.current) return;
      const dur = durationRef.current;
      if (dur <= 0) return;
      let pos: number;
      if (engineRef.current === 'spotify') {
        const c = spotifyClock.current;
        pos = (c.position + (c.paused ? 0 : Date.now() - c.at)) / 1000;
      } else {
        pos = audioRef.current?.currentTime ?? 0;
      }
      const queue = queueRef.current;
      const hasNext = userQueueRef.current.length > 0 || (queue.length > 1 && queue.some(t => t.id === currentRef.current?.id));
      const fade = Math.min(fadeRef.current, dur * 0.3);
      const remaining = dur - pos;
      const fadeIn = pos < fade ? pos / fade : 1;
      const fadeOut = hasNext && remaining < fade ? remaining / fade : 1;
      const gain = Math.min(Math.max(Math.min(fadeIn, fadeOut), 0), 1);
      if (Math.abs(gain - gainRef.current) > 0.01) { gainRef.current = gain; applyVolume(); }
      if (hasNext && !djAdvanced.current && remaining <= 0.4) {
        djAdvanced.current = true;
        nextRef.current();
      }
    }, 100);
    return () => { window.clearInterval(id); gainRef.current = 1; applyVolume(); };
  }, [autoDj, applyVolume]);

  const spotify = useMemo<SpotifyConnection>(() => ({
    connected,
    ready: sdkReady,
    busy: connecting || disconnectMutation.isPending,
    connect: () => {
      setConnecting(true);
      getSpotifyAuthorizeUrl()
        .then(r => window.location.assign(r.url))
        .catch(() => { setConnecting(false); setError('Spotify is not available right now'); });
    },
    disconnect: () => {
      disconnectMutation.mutate(undefined, {
        onSuccess: () => {
          cachedToken = null;
          if (engineRef.current === 'spotify') { currentRef.current = null; setCurrent(null); setPlaying(false); }
          qc.invalidateQueries({ queryKey: getGetSpotifyStatusQueryKey() });
        },
      });
    },
  }), [connected, sdkReady, connecting, disconnectMutation, qc]);

  const value = useMemo(
    () => ({ current, playing, loading, error, currentTime, duration, volume, spotify, canPlay, playTrack, toggle, seek, setVolume, next, previous, userQueue, playNext, addToQueue, removeFromQueue, clearQueue, playFromQueue, autoDj, setAutoDj, fadeSeconds, setFadeSeconds }),
    [current, playing, loading, error, currentTime, duration, volume, spotify, canPlay, playTrack, toggle, seek, setVolume, next, previous, userQueue, playNext, addToQueue, removeFromQueue, clearQueue, playFromQueue, autoDj, setAutoDj, fadeSeconds, setFadeSeconds],
  );
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
