// The real browser implementations behind the engine's seams. Kept separate so the engine itself, and its
// tests, never import anything that needs a browser.
import { SoundTouchNode } from '@soundtouchjs/audio-worklet';
import processorUrl from '@soundtouchjs/audio-worklet/processor?url';
import { guess } from 'web-audio-beat-detector';
import { createAnalysisCache } from './analysisCache';
import type { EngineDeps } from './engine';
import { MAX_PREVIEW_BYTES } from './mixable';

export function browserDeps(): EngineDeps {
  return {
    createContext: () => new AudioContext({ latencyHint: 'interactive' }),
    createStretch: async ctx => {
      if (!ctx.audioWorklet) return null;
      await SoundTouchNode.register(ctx, processorUrl);
      return () => new SoundTouchNode({ context: ctx });
    },
    loadAudio: async (ctx, url, signal) => {
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error(`Preview request failed (${res.status})`);
      const length = Number(res.headers.get('content-length') ?? 0);
      if (length > MAX_PREVIEW_BYTES) throw new Error('Preview is too large');
      const data = await res.arrayBuffer();
      if (data.byteLength > MAX_PREVIEW_BYTES) throw new Error('Preview is too large');
      return ctx.decodeAudioData(data);
    },
    analyze: async buffer => {
      const { bpm, offset } = await guess(buffer);
      return { bpm, offset };
    },
    cache: createAnalysisCache(typeof window === 'undefined' ? null : window.localStorage),
  };
}
