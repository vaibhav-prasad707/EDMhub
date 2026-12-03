// Minimal typings for the parts of MusicKit JS v3 this app uses.
export type MusicKitInstance = {
  isAuthorized: boolean;
  playbackState: number;
  currentPlaybackTime: number;
  currentPlaybackDuration: number;
  volume: number;
  authorize(): Promise<string>;
  unauthorize(): Promise<void>;
  setQueue(options: { song: string }): Promise<unknown>;
  play(): Promise<unknown>;
  pause(): void | Promise<void>;
  stop(): void | Promise<void>;
  seekToTime(seconds: number): Promise<unknown>;
  addEventListener(event: string, cb: (payload: any) => void): void;
  removeEventListener(event: string, cb: (payload: any) => void): void;
};

type MusicKitGlobal = {
  configure(options: { developerToken: string; app: { name: string; build: string } }): Promise<MusicKitInstance>;
  getInstance(): MusicKitInstance;
  PlaybackStates: { playing: number; paused: number; ended: number; stopped: number };
};

declare global {
  interface Window {
    MusicKit?: MusicKitGlobal;
  }
}

let scriptPromise: Promise<MusicKitGlobal> | null = null;

/** Loads Apple's MusicKit script once. Resolves when window.MusicKit is ready. */
export function loadMusicKit(): Promise<MusicKitGlobal> {
  if (window.MusicKit) return Promise.resolve(window.MusicKit);
  if (!scriptPromise) {
    scriptPromise = new Promise<MusicKitGlobal>((resolve, reject) => {
      document.addEventListener('musickitloaded', () => (window.MusicKit ? resolve(window.MusicKit) : reject(new Error('MusicKit missing'))), { once: true });
      const script = document.createElement('script');
      script.src = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onerror = () => { scriptPromise = null; reject(new Error('Could not load Apple Music')); };
      document.body.appendChild(script);
    });
  }
  return scriptPromise;
}
