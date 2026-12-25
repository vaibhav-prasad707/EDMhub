import type { Track } from '@workspace/api-client-react';
import { describe, expect, it, vi } from 'vitest';
import { createAnalysisCache } from './analysisCache';
import { beatPhase } from './beatmath';
import { MixerEngine, type EngineDeps } from './engine';
import { FakeContext, FakeGain, FakeSource, FakeStretch, fakeBuffer } from './testing/fakeAudio';

const ITUNES = 'https://audio-ssl.itunes.apple.com/itunes-assets/clip.m4a';

function track(id: string, previewUrl: string | null = ITUNES): Track {
  return { id, title: `Track ${id}`, artistName: 'Artist', genre: 'House', releaseYear: 2024, duration: '03:00', color: '#fff', previewUrl } as Track;
}

function memoryStorage() {
  const data: Record<string, string> = {};
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
}

function setup(overrides: Partial<EngineDeps> = {}) {
  const ctx = new FakeContext();
  const cache = createAnalysisCache(memoryStorage());
  const deps: EngineDeps = {
    createContext: () => ctx as unknown as AudioContext,
    createStretch: async () => () => new FakeStretch() as never,
    loadAudio: vi.fn(async () => fakeBuffer(30)),
    analyze: vi.fn(async () => ({ bpm: 128, offset: 0.1 })),
    cache,
    ...overrides,
  };
  const engine = new MixerEngine(deps);
  return { engine, ctx, deps, cache };
}

const lastSource = (ctx: FakeContext): FakeSource => ctx.sources[ctx.sources.length - 1];

/** Resolves a loadAudio promise on demand, to test overlapping loads. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

async function loaded(engine: MixerEngine, id: 'A' | 'B', t = track(id)) {
  await engine.load(id, t);
}

describe('loading', () => {
  it('loads and analyses a preview', async () => {
    const { engine, cache } = setup();
    await loaded(engine, 'A');
    const d = engine.getSnapshot().decks.A;
    expect(d.status).toBe('ready');
    expect(d.analysis).toBe('done');
    expect(d.bpm).toBe(128);
    expect(d.offset).toBeCloseTo(0.1);
    expect(d.duration).toBe(30);
    expect(d.peaks?.length).toBeGreaterThan(0);
    expect(cache.get('A')).toEqual({ bpm: 128, offset: 0.1 });
  });

  it('becomes ready after init, and reports whether the stretcher exists', async () => {
    const { engine } = setup();
    expect(engine.getSnapshot().ready).toBe(false);
    await engine.ready;
    expect(engine.getSnapshot().ready).toBe(true);
    expect(engine.getSnapshot().stretchAvailable).toBe(true);
  });

  it('refuses a track whose preview cannot be mixed', async () => {
    const { engine, deps } = setup();
    await loaded(engine, 'A', track('seed', 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3'));
    expect(deps.loadAudio).not.toHaveBeenCalled();
    const d = engine.getSnapshot().decks.A;
    expect(d.status).toBe('empty');
    expect(d.notice).toMatch(/preview/i);
    await loaded(engine, 'A', track('none', null));
    expect(deps.loadAudio).not.toHaveBeenCalled();
  });

  it('uses cached analysis without analysing again', async () => {
    const { engine, deps, cache } = setup();
    cache.set('A', { bpm: 100, offset: 0.3 });
    await loaded(engine, 'A');
    expect(deps.analyze).not.toHaveBeenCalled();
    expect(engine.getSnapshot().decks.A.bpm).toBe(100);
  });

  it('normalises a half-time reading', async () => {
    const { engine } = setup({ analyze: async () => ({ bpm: 64, offset: 0 }) });
    await loaded(engine, 'A');
    expect(engine.getSnapshot().decks.A.bpm).toBe(128);
  });

  it('stays playable when the beat detector fails', async () => {
    const { engine } = setup({ analyze: async () => { throw new Error('no beats'); } });
    await loaded(engine, 'A');
    const d = engine.getSnapshot().decks.A;
    expect(d.status).toBe('ready');
    expect(d.analysis).toBe('failed');
    expect(d.bpm).toBeNull();
    await engine.togglePlay('A');
    expect(engine.getSnapshot().decks.A.playing).toBe(true);
  });

  it('shows an error when the audio cannot be fetched', async () => {
    const { engine } = setup({ loadAudio: async () => { throw new Error('404'); } });
    await loaded(engine, 'A');
    const d = engine.getSnapshot().decks.A;
    expect(d.status).toBe('error');
    expect(d.error).toBeTruthy();
  });

  it('drops a slow load that a newer one has replaced', async () => {
    const first = deferred<AudioBuffer>();
    let calls = 0;
    const { engine, deps } = setup({
      loadAudio: vi.fn(() => (++calls === 1 ? first.promise : Promise.resolve(fakeBuffer(20)))),
    });
    const slow = engine.load('A', track('slow'));
    await engine.ready;
    await new Promise(r => setTimeout(r, 0));
    await engine.load('A', track('fast'));
    first.resolve(fakeBuffer(30));
    await slow;
    const d = engine.getSnapshot().decks.A;
    expect(d.track?.id).toBe('fast');
    expect(d.duration).toBe(20);
    expect(deps.analyze).toHaveBeenCalledTimes(1);
  });

  it('keeps mixer settings when a new track is loaded or the deck is emptied', async () => {
    const { engine } = setup();
    await loaded(engine, 'A');
    engine.setEq('A', 'low', -1);
    engine.setVolume('A', 0.4);
    await loaded(engine, 'A', track('A2'));
    expect(engine.getSnapshot().decks.A.eq.low).toBe(-1);
    expect(engine.getSnapshot().decks.A.volume).toBe(0.4);
    engine.unload('A');
    const d = engine.getSnapshot().decks.A;
    expect(d.status).toBe('empty');
    expect(d.track).toBeNull();
    expect(d.eq.low).toBe(-1);
  });
});

describe('transport', () => {
  it('plays from the start, pauses where it is, and resumes from there', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    expect(engine.getSnapshot().decks.A.playing).toBe(true);
    expect(lastSource(ctx).startedAt).toBe(0);
    ctx.currentTime = 2;
    expect(engine.getPosition('A')).toBeCloseTo(2);
    await engine.togglePlay('A');
    expect(engine.getSnapshot().decks.A.playing).toBe(false);
    expect(lastSource(ctx).stopped).toBe(true);
    ctx.currentTime = 10;
    expect(engine.getPosition('A')).toBeCloseTo(2);
    await engine.togglePlay('A');
    expect(lastSource(ctx).startedAt).toBeCloseTo(2);
  });

  it('resumes the audio context on play (autoplay policy)', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    expect(ctx.resumed).toBe(1);
  });

  it('does nothing on an empty deck', async () => {
    const { engine } = setup();
    await engine.ready;
    await engine.togglePlay('A');
    expect(engine.getSnapshot().decks.A.playing).toBe(false);
  });

  it('seeks by fraction, while playing and while paused', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    engine.seekFraction('A', 0.5);
    expect(engine.getPosition('A')).toBeCloseTo(15);
    await engine.togglePlay('A');
    engine.seekFraction('A', 0.1);
    expect(lastSource(ctx).startedAt).toBeCloseTo(3);
    engine.seekFraction('A', 7); // clamped
    expect(engine.getPosition('A')).toBeLessThanOrEqual(30);
  });

  it('loops on a whole number of beats once the grid is known', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    const src = lastSource(ctx);
    const period = 60 / 128;
    expect(src.loop).toBe(true);
    expect(src.loopStart).toBeCloseTo(0.1);
    expect((src.loopEnd - src.loopStart) / period).toBeCloseTo(63);
  });

  it('loops the whole clip when there is no grid', async () => {
    const { engine, ctx } = setup({ analyze: async () => { throw new Error('x'); } });
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    const src = lastSource(ctx);
    expect(src.loop).toBe(true);
    expect([src.loopStart, src.loopEnd]).toEqual([0, 30]);
  });

  it('stops and returns to the start at the end when looping is off', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    engine.setLoop('A', false);
    await engine.togglePlay('A');
    const src = lastSource(ctx);
    expect(src.loop).toBe(false);
    ctx.currentTime = 30;
    src.onended?.();
    expect(engine.getSnapshot().decks.A.playing).toBe(false);
    expect(engine.getPosition('A')).toBe(0);
  });

  it('pauseAll stops both decks', async () => {
    const { engine } = setup();
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    await engine.togglePlay('A');
    await engine.togglePlay('B');
    expect(engine.anyPlaying()).toBe(true);
    engine.pauseAll();
    expect(engine.anyPlaying()).toBe(false);
  });
});

describe('tempo and key', () => {
  it('sets the source and stretcher rates together, with key lock cancelling the pitch change', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    engine.setTempoPct('A', 4);
    const src = lastSource(ctx);
    expect(src.playbackRate.value).toBeCloseTo(1.04);
    const st = (src.connections[0] as unknown) as FakeStretch;
    expect(st.playbackRate.value).toBeCloseTo(1.04);
    expect(st.pitch.value).toBe(1);
  });

  it('lets the pitch follow the tempo with key lock off', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    engine.setKeyLock('A', false);
    engine.setTempoPct('A', -5);
    const st = (lastSource(ctx).connections[0] as unknown) as FakeStretch;
    expect(st.pitch.value).toBeCloseTo(0.95);
    expect(engine.getSnapshot().decks.A.keyLock).toBe(false);
  });

  it('shifts pitch in whole semitones within +/-12', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    engine.setPitch('A', 3.6);
    const st = (lastSource(ctx).connections[0] as unknown) as FakeStretch;
    expect(st.pitchSemitones.value).toBe(4);
    engine.setPitch('A', -99);
    expect(engine.getSnapshot().decks.A.pitch).toBe(-12);
  });

  it('keeps the playhead continuous when the tempo changes', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    ctx.currentTime = 4;
    engine.setTempoPct('A', 8);
    expect(engine.getPosition('A')).toBeCloseTo(4);
    ctx.currentTime = 5;
    expect(engine.getPosition('A')).toBeCloseTo(4 + 1.08);
  });

  it('widens the range for a big change and clamps at the wide limit', async () => {
    const { engine } = setup();
    await loaded(engine, 'A');
    expect(engine.getSnapshot().decks.A.tempoRange).toBe(8);
    engine.setTempoPct('A', 12);
    expect(engine.getSnapshot().decks.A.tempoRange).toBe(16);
    expect(engine.getSnapshot().decks.A.tempoPct).toBe(12);
    engine.setTempoPct('A', 50);
    expect(engine.getSnapshot().decks.A.tempoPct).toBe(16);
    engine.setTempoRange('A', 8);
    expect(engine.getSnapshot().decks.A.tempoPct).toBe(8);
  });

  it('falls back to plain playback rate when the stretcher is unavailable', async () => {
    const { engine, ctx } = setup({ createStretch: async () => null });
    await loaded(engine, 'A');
    expect(engine.getSnapshot().stretchAvailable).toBe(false);
    await engine.togglePlay('A');
    expect(() => engine.setTempoPct('A', 3)).not.toThrow();
    expect(lastSource(ctx).playbackRate.value).toBeCloseTo(1.03);
  });

  it('falls back the same way if registering the worklet throws', async () => {
    const { engine } = setup({ createStretch: async () => { throw new Error('no worklet'); } });
    await engine.ready;
    expect(engine.getSnapshot().ready).toBe(true);
    expect(engine.getSnapshot().stretchAvailable).toBe(false);
  });
});

describe('sync', () => {
  it('matches the tempo to the other deck', async () => {
    const { engine } = setup({
      analyze: vi.fn().mockResolvedValueOnce({ bpm: 128, offset: 0.1 }).mockResolvedValueOnce({ bpm: 120, offset: 0.2 }),
    });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    engine.sync('B');
    const b = engine.getSnapshot().decks.B;
    expect(b.tempoPct).toBeCloseTo((128 / 120 - 1) * 100, 5);
    expect(b.synced).toBe(true);
  });

  it('accounts for the other deck already being pitched', async () => {
    const { engine } = setup({
      analyze: vi.fn().mockResolvedValueOnce({ bpm: 128, offset: 0 }).mockResolvedValueOnce({ bpm: 128, offset: 0 }),
    });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    engine.setTempoPct('A', 5);
    engine.sync('B');
    expect(engine.getSnapshot().decks.B.tempoPct).toBeCloseTo(5, 5);
  });

  it('syncs half-time against double-time as 1x', async () => {
    const { engine } = setup({
      analyze: vi.fn().mockResolvedValueOnce({ bpm: 140, offset: 0 }).mockResolvedValueOnce({ bpm: 70, offset: 0 }),
    });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    // the second reading (70) is folded to 140 by normalisation, so force a real half-time case
    engine.scaleBpm('B', 0.5);
    engine.sync('B');
    expect(Math.abs(engine.getSnapshot().decks.B.tempoPct)).toBeLessThan(0.001);
  });

  it('lines the beats up with the other deck, using the smallest jump', async () => {
    const { engine, ctx } = setup({
      analyze: vi.fn().mockResolvedValueOnce({ bpm: 128, offset: 0.1 }).mockResolvedValueOnce({ bpm: 120, offset: 0.2 }),
    });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    await engine.togglePlay('A');
    ctx.currentTime = 3.3;
    await engine.togglePlay('B');
    ctx.currentTime = 4.7;
    const before = engine.getPosition('B');
    engine.sync('B');
    const a = engine.getSnapshot().decks.A;
    const b = engine.getSnapshot().decks.B;
    const phaseA = beatPhase(engine.getPosition('A'), a.bpm!, a.offset);
    const phaseB = beatPhase(engine.getPosition('B'), b.bpm!, b.offset);
    const diff = Math.abs(phaseA - phaseB);
    expect(Math.min(diff, 1 - diff)).toBeLessThan(0.001);
    expect(Math.abs(engine.getPosition('B') - before)).toBeLessThanOrEqual(0.5 * 60 / 120 + 1e-6);
  });

  it('aligns a deck that was synced while stopped at the moment it starts', async () => {
    const { engine, ctx } = setup({
      analyze: vi.fn().mockResolvedValueOnce({ bpm: 128, offset: 0.1 }).mockResolvedValueOnce({ bpm: 128, offset: 0.35 }),
    });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    engine.sync('B'); // A is not playing yet, so only the tempo can be matched
    await engine.togglePlay('A');
    ctx.currentTime = 2.2;
    await engine.togglePlay('B');
    const a = engine.getSnapshot().decks.A;
    const b = engine.getSnapshot().decks.B;
    const diff = Math.abs(beatPhase(engine.getPosition('A'), a.bpm!, a.offset) - beatPhase(engine.getPosition('B'), b.bpm!, b.offset));
    expect(Math.min(diff, 1 - diff)).toBeLessThan(0.001);
  });

  it('keeps the two decks in lockstep as time passes', async () => {
    const { engine, ctx } = setup({
      analyze: vi.fn().mockResolvedValueOnce({ bpm: 128, offset: 0.1 }).mockResolvedValueOnce({ bpm: 120, offset: 0.2 }),
    });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    await engine.togglePlay('A');
    await engine.togglePlay('B');
    engine.sync('B');
    ctx.currentTime += 20;
    const a = engine.getSnapshot().decks.A;
    const b = engine.getSnapshot().decks.B;
    const diff = Math.abs(beatPhase(engine.getPosition('A'), a.bpm!, a.offset) - beatPhase(engine.getPosition('B'), b.bpm!, b.offset));
    expect(Math.min(diff, 1 - diff)).toBeLessThan(0.02);
  });

  it('explains itself when a deck has no BPM', async () => {
    const { engine } = setup({ analyze: async () => { throw new Error('x'); } });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    engine.sync('B');
    expect(engine.getSnapshot().decks.B.notice).toMatch(/BPM/);
    expect(engine.getSnapshot().decks.B.synced).toBe(false);
  });

  it('refuses a BPM gap that is too big', async () => {
    const { engine } = setup({
      analyze: vi.fn().mockResolvedValueOnce({ bpm: 143, offset: 0 }).mockResolvedValueOnce({ bpm: 100, offset: 0 }),
    });
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    engine.sync('B');
    const b = engine.getSnapshot().decks.B;
    expect(b.notice).toMatch(/too big/);
    expect(b.tempoPct).toBe(0);
  });

  it('drops the sync flag when the tempo or grid is changed by hand', async () => {
    const { engine } = setup();
    await loaded(engine, 'A');
    await loaded(engine, 'B');
    engine.sync('B');
    expect(engine.getSnapshot().decks.B.synced).toBe(true);
    engine.setTempoPct('B', 1);
    expect(engine.getSnapshot().decks.B.synced).toBe(false);
    engine.sync('B');
    engine.nudgeGrid('B', 0.01);
    expect(engine.getSnapshot().decks.B.synced).toBe(false);
  });
});

describe('grid corrections', () => {
  it('halves and doubles the BPM and remembers the correction', async () => {
    const { engine, cache } = setup();
    await loaded(engine, 'A');
    engine.scaleBpm('A', 0.5);
    expect(engine.getSnapshot().decks.A.bpm).toBe(64);
    expect(cache.get('A')?.bpm).toBe(64);
    engine.scaleBpm('A', 2);
    expect(engine.getSnapshot().decks.A.bpm).toBe(128);
  });

  it('fine-tunes the BPM to two decimals', async () => {
    const { engine } = setup();
    await loaded(engine, 'A');
    engine.adjustBpm('A', 0.1);
    engine.adjustBpm('A', 0.1);
    expect(engine.getSnapshot().decks.A.bpm).toBe(128.2);
  });

  it('rebuilds the loop when the grid changes', async () => {
    const { engine, ctx } = setup();
    await loaded(engine, 'A');
    await engine.togglePlay('A');
    engine.scaleBpm('A', 0.5);
    const src = lastSource(ctx);
    const period = 60 / 64;
    expect((src.loopEnd - src.loopStart) / period).toBeCloseTo(Math.floor((30 - 0.1) / period));
  });

  it('nudges the first-beat offset but never below zero', async () => {
    const { engine } = setup();
    await loaded(engine, 'A');
    engine.nudgeGrid('A', 0.05);
    expect(engine.getSnapshot().decks.A.offset).toBeCloseTo(0.15);
    engine.nudgeGrid('A', -5);
    expect(engine.getSnapshot().decks.A.offset).toBe(0);
  });

  it('ignores grid edits with no BPM', async () => {
    const { engine } = setup({ analyze: async () => { throw new Error('x'); } });
    await loaded(engine, 'A');
    engine.scaleBpm('A', 2);
    engine.adjustBpm('A', 1);
    engine.nudgeGrid('A', 1);
    expect(engine.getSnapshot().decks.A.bpm).toBeNull();
  });
});

describe('mixer', () => {
  it('applies equal-power crossfader gains to the decks', async () => {
    const { engine } = setup();
    await engine.ready;
    const outputs = (): number[] => {
      // each deck's output gain is the last node in its chain; reach it via the master connections
      const master = (engine as unknown as { master: FakeGain }).master;
      const decks = (engine as unknown as { decks: Record<string, { output: FakeGain }> }).decks;
      expect(master).toBeTruthy();
      return [decks.A.output.gain.value, decks.B.output.gain.value];
    };
    engine.setCrossfader(-1);
    expect(outputs()[0]).toBeCloseTo(1);
    expect(outputs()[1]).toBeCloseTo(0);
    engine.setCrossfader(1);
    expect(outputs()[0]).toBeCloseTo(0);
    expect(outputs()[1]).toBeCloseTo(1);
    engine.setCrossfader(0);
    expect(outputs()[0]).toBeCloseTo(Math.SQRT1_2);
    expect(engine.getSnapshot().crossfader).toBe(0);
  });

  it('clamps and stores eq, filter and volume', async () => {
    const { engine } = setup();
    await engine.ready;
    engine.setEq('B', 'high', 9);
    engine.setFilter('B', -9);
    engine.setVolume('B', 9);
    const d = engine.getSnapshot().decks.B;
    expect(d.eq.high).toBe(1);
    expect(d.filter).toBe(-1);
    expect(d.volume).toBe(1);
    engine.setVolume('B', -3);
    expect(engine.getSnapshot().decks.B.volume).toBe(0);
  });

  it('notifies subscribers of changes and stops after unsubscribe', async () => {
    const { engine } = setup();
    await engine.ready;
    const spy = vi.fn();
    const off = engine.subscribe(spy);
    engine.setVolume('A', 0.5);
    expect(spy).toHaveBeenCalledTimes(1);
    off();
    engine.setVolume('A', 0.6);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('returns a new snapshot object per change but a stable one in between', async () => {
    const { engine } = setup();
    await engine.ready;
    const a = engine.getSnapshot();
    expect(engine.getSnapshot()).toBe(a);
    engine.setVolume('A', 0.5);
    expect(engine.getSnapshot()).not.toBe(a);
  });

  it('reads a master level of 0 to 1', async () => {
    const { engine } = setup();
    await engine.ready;
    const level = engine.getLevel();
    expect(level).toBeGreaterThanOrEqual(0);
    expect(level).toBeLessThanOrEqual(1);
  });
});

describe('dispose', () => {
  it('closes the audio context and ignores a load that finishes afterwards', async () => {
    const gate = deferred<AudioBuffer>();
    const { engine, ctx } = setup({ loadAudio: () => gate.promise });
    const pending = engine.load('A', track('A'));
    await engine.ready;
    await new Promise(r => setTimeout(r, 0));
    engine.dispose();
    gate.resolve(fakeBuffer(30));
    await expect(pending).resolves.toBeUndefined();
    expect(ctx.closed).toBe(true);
  });
});
