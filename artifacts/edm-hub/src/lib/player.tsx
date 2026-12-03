import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getAppleMusicDeveloperToken,
  getGetAppleMusicStatusQueryKey,
  getGetSpotifyStatusQueryKey,
  getSpotifyAccessToken,
  getSpotifyAuthorizeUrl,
  useDisconnectAppleMusic,
  useDisconnectSpotify,
  useGetAppleMusicStatus,
  useGetSpotifyStatus,
  useLinkAppleMusic,
  type Track,
} from '@workspace/api-client-react';
import { toast } from '@/hooks/use-toast';
import { loadMusicKit, type MusicKitInstance } from '@/lib/musickit';
import { loadSpotifySdk, type SpotifyPlayer, type SpotifyPlayerState } from '@/lib/spotify-sdk';

type SpotifyConnection = {
  connected: boolean; // the user has linked a Spotify account
  ready: boolean; // the in-browser Spotify device is up
  busy: boolean;
  connect: () => void;
  disconnect: () => void;
};

type AppleMusicConnection = {
  connected: boolean; // the user has linked an Apple Music account
  ready: boolean; // MusicKit is configured and authorized in this browser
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
  appleMusic: AppleMusicConnection;
  canPlay: (track: Track) => boolean;
  playTrack: (track: Track, queue?: Track[]) => void;
  toggle: () => void;
  seek: (fraction: number) => void;
  setVolume: (volume: number) => void;
  next: () => void;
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

// One MusicKit instance per page. The developer token is a short-lived JWT signed by the server.
let musicKitPromise: Promise<MusicKitInstance> | null = null;
function getMusicKit(): Promise<MusicKitInstance> {
  if (!musicKitPromise) {
    musicKitPromise = (async () => {
      const [MusicKit, dev] = await Promise.all([loadMusicKit(), getAppleMusicDeveloperToken()]);
      return MusicKit.configure({ developerToken: dev.token, app: { name: 'EDM Hub', build: '1.0' } });
    })();
    musicKitPromise.catch(() => { musicKitPromise = null; });
  }
  return musicKitPromise;
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const spotifyRef = useRef<SpotifyPlayer | null>(null);
  const deviceRef = useRef<string | null>(null);
  const engineRef = useRef<'preview' | 'spotify' | 'apple'>('preview');
  const queueRef = useRef<Track[]>([]);
  const currentRef = useRef<Track | null>(null);
  const volumeRef = useRef(0.8);
  const musicRef = useRef<MusicKitInstance | null>(null);
  const spotifyClock = useRef({ position: 0, at: 0, paused: true });
  const endedHandled = useRef(false);

  const [current, setCurrent] = useState<Track | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [sdkReady, setSdkReady] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [appleReady, setAppleReady] = useState(false);
  const [appleConnecting, setAppleConnecting] = useState(false);

  const status = useGetSpotifyStatus({ query: { queryKey: getGetSpotifyStatusQueryKey(), staleTime: 60_000 } });
  const connected = status.data?.connected ?? false;
  const disconnectMutation = useDisconnectSpotify();

  const appleStatus = useGetAppleMusicStatus({ query: { queryKey: getGetAppleMusicStatusQueryKey(), staleTime: 60_000 } });
  const appleConnected = appleStatus.data?.connected ?? false;
  const appleLink = useLinkAppleMusic();
  const appleUnlink = useDisconnectAppleMusic();

  const canPlay = useCallback(
    (track: Track) => Boolean(track.previewUrl) || Boolean(track.spotifyUri && sdkReady) || Boolean(track.appleMusicId && appleReady),
    [sdkReady, appleReady],
  );

  const stopPreview = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused) audio.pause();
  }, []);

  const startPreview = useCallback((track: Track): boolean => {
    const audio = audioRef.current;
    if (!audio || !track.previewUrl) return false;
    void musicRef.current?.pause();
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
    void musicRef.current?.pause();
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

  const startApple = useCallback(async (track: Track): Promise<boolean> => {
    const music = musicRef.current;
    if (!music || !track.appleMusicId) return false;
    stopPreview();
    void spotifyRef.current?.pause();
    engineRef.current = 'apple';
    currentRef.current = track;
    endedHandled.current = false;
    setCurrent(track);
    setCurrentTime(0);
    setDuration(0);
    setLoading(true);
    try {
      await music.setQueue({ song: track.appleMusicId });
      await music.play();
      return true;
    } catch {
      setLoading(false);
      return false;
    }
  }, [stopPreview]);

  const start = useCallback(async (track: Track) => {
    setError(null);
    // Full-track engines first (Spotify, then Apple Music); the preview clip is the fallback.
    if (track.spotifyUri && sdkReady && await startSpotify(track)) return;
    if (track.appleMusicId && appleReady && await startApple(track)) return;
    if (startPreview(track)) {
      if ((track.spotifyUri && sdkReady) || (track.appleMusicId && appleReady)) setError('Full-track playback unavailable, playing a preview');
      return;
    }
    setError(track.spotifyUri || track.appleMusicId ? 'Full-track playback failed for this account' : 'No audio available for this track');
  }, [sdkReady, appleReady, startPreview, startSpotify, startApple]);

  const next = useCallback(() => {
    const queue = queueRef.current;
    const idx = queue.findIndex(t => t.id === currentRef.current?.id);
    if (idx >= 0 && queue.length > 1) void start(queue[(idx + 1) % queue.length]);
  }, [start]);

  // `next` changes whenever Spotify becomes ready (it depends on `start`, which depends on `sdkReady`).
  // The two engine effects below must not re-run for that, or they would tear down the audio element
  // and the Spotify player mid-song, so they call it through a ref instead.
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

  // Warm MusicKit up front so the Connect click can open Apple's consent popup immediately.
  useEffect(() => { getMusicKit().catch(() => undefined); }, []);

  // Apple Music engine: MusicKit JS, only for users who linked an account.
  useEffect(() => {
    if (!appleConnected) return;
    let cancelled = false;
    let music: MusicKitInstance | null = null;
    const onState = ({ state }: { state: number }) => {
      if (engineRef.current !== 'apple') return;
      const S = window.MusicKit?.PlaybackStates;
      if (!S) return;
      if (state === S.playing) { setPlaying(true); setLoading(false); }
      else if (state === S.paused || state === S.stopped) { setPlaying(false); setLoading(false); }
      else if (state === S.ended) {
        setPlaying(false);
        if (!endedHandled.current) { endedHandled.current = true; nextRef.current(); }
      } else setLoading(true); // loading, waiting, seeking, ...
    };
    const onTime = ({ currentPlaybackTime, currentPlaybackDuration }: { currentPlaybackTime: number; currentPlaybackDuration: number }) => {
      if (engineRef.current !== 'apple') return;
      setCurrentTime(currentPlaybackTime || 0);
      setDuration(currentPlaybackDuration || 0);
    };
    const onError = () => {
      if (engineRef.current !== 'apple') return;
      const t = currentRef.current;
      if (t && startPreview(t)) setError('Apple Music could not play this track, playing a preview');
      else setError('Apple Music could not play this track');
    };
    getMusicKit().then(m => {
      if (cancelled) return;
      music = m;
      musicRef.current = m;
      m.volume = volumeRef.current;
      m.addEventListener('playbackStateDidChange', onState);
      m.addEventListener('playbackTimeDidChange', onTime);
      m.addEventListener('mediaPlaybackError', onError);
      // Linked on another device, or the browser's Music User Token expired: user must reconnect.
      setAppleReady(m.isAuthorized);
    }).catch(() => setError('Could not load Apple Music'));
    return () => {
      cancelled = true;
      music?.removeEventListener('playbackStateDidChange', onState);
      music?.removeEventListener('playbackTimeDidChange', onTime);
      music?.removeEventListener('mediaPlaybackError', onError);
      musicRef.current = null;
      setAppleReady(false);
    };
  }, [appleConnected, startPreview]);

  // The SDK only reports state on changes, so advance the progress bar locally while playing.
  useEffect(() => {
    if (!playing || engineRef.current !== 'spotify') return;
    const id = window.setInterval(() => {
      const c = spotifyClock.current;
      if (!c.paused) setCurrentTime((c.position + (Date.now() - c.at)) / 1000);
    }, 500);
    return () => window.clearInterval(id);
  }, [playing]);

  const toggleApple = useCallback(() => {
    const music = musicRef.current;
    if (!music) return;
    if (music.playbackState === window.MusicKit?.PlaybackStates.playing) void music.pause();
    else music.play().catch(() => setError('Could not play this track'));
  }, []);

  const playTrack = useCallback((track: Track, queue?: Track[]) => {
    if (queue) queueRef.current = queue.filter(canPlay);
    else if (!queueRef.current.some(t => t.id === track.id)) queueRef.current = [track];
    // Clicking the track that is already loaded toggles it instead of restarting.
    if (currentRef.current?.id === track.id && (engineRef.current !== 'preview' || audioRef.current?.src)) {
      if (engineRef.current === 'spotify') void spotifyRef.current?.togglePlay();
      else if (engineRef.current === 'apple') toggleApple();
      else {
        const audio = audioRef.current!;
        if (audio.paused) audio.play().catch(() => setError('Could not play this track'));
        else audio.pause();
      }
      return;
    }
    void spotifyRef.current?.activateElement(); // must run inside the click that starts playback
    void start(track);
  }, [canPlay, start, toggleApple]);

  const toggle = useCallback(() => {
    if (!currentRef.current) return;
    if (engineRef.current === 'spotify') { void spotifyRef.current?.togglePlay(); return; }
    if (engineRef.current === 'apple') { toggleApple(); return; }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(() => setError('Could not play this track'));
    else audio.pause();
  }, [toggleApple]);

  const seek = useCallback((fraction: number) => {
    const f = Math.min(Math.max(fraction, 0), 1);
    if (engineRef.current === 'spotify') {
      if (duration > 0) void spotifyRef.current?.seek(Math.round(f * duration * 1000));
      return;
    }
    if (engineRef.current === 'apple') {
      if (duration > 0) void musicRef.current?.seekToTime(f * duration);
      return;
    }
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration)) audio.currentTime = f * audio.duration;
  }, [duration]);

  const setVolume = useCallback((value: number) => {
    const v = Math.min(Math.max(value, 0), 1);
    volumeRef.current = v;
    if (audioRef.current) audioRef.current.volume = v;
    void spotifyRef.current?.setVolume(v);
    if (musicRef.current) musicRef.current.volume = v;
    setVolumeState(v);
  }, []);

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

  const appleMusic = useMemo<AppleMusicConnection>(() => ({
    connected: appleConnected,
    ready: appleReady,
    busy: appleConnecting || appleUnlink.isPending,
    connect: () => {
      setAppleConnecting(true);
      getMusicKit()
        .then(m => m.authorize())
        .then(token => appleLink.mutateAsync({ data: { musicUserToken: token } }))
        .then(() => qc.invalidateQueries({ queryKey: getGetAppleMusicStatusQueryKey() }))
        .catch((err: unknown) => {
          const status = (err as { status?: number } | null)?.status;
          const description = status === 503
            ? 'Apple Music is not set up on this server yet (missing MusicKit credentials).'
            : status === 400
              ? 'Apple rejected the sign-in. Try again.'
              : 'The Apple Music popup was closed or could not open. Try again.';
          toast({ title: 'Apple Music connection failed', description, variant: 'destructive' });
        })
        .finally(() => setAppleConnecting(false));
    },
    disconnect: () => {
      appleUnlink.mutate(undefined, {
        onSuccess: () => {
          void musicRef.current?.unauthorize().catch(() => undefined);
          if (engineRef.current === 'apple') { void musicRef.current?.pause(); currentRef.current = null; setCurrent(null); setPlaying(false); }
          qc.invalidateQueries({ queryKey: getGetAppleMusicStatusQueryKey() });
        },
      });
    },
  }), [appleConnected, appleReady, appleConnecting, appleUnlink, appleLink, qc]);

  const value = useMemo(
    () => ({ current, playing, loading, error, currentTime, duration, volume, spotify, appleMusic, canPlay, playTrack, toggle, seek, setVolume, next }),
    [current, playing, loading, error, currentTime, duration, volume, spotify, appleMusic, canPlay, playTrack, toggle, seek, setVolume, next],
  );
  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}
