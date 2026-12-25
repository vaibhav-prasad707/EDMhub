import { describe, expect, it } from 'vitest';
import { ANALYSIS_STORAGE_KEY, createAnalysisCache } from './analysisCache';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
}

describe('analysis cache', () => {
  it('round-trips an analysis', () => {
    const cache = createAnalysisCache(memoryStorage());
    expect(cache.get('t1')).toBeNull();
    cache.set('t1', { bpm: 127.5, offset: 0.21 });
    expect(cache.get('t1')).toEqual({ bpm: 127.5, offset: 0.21 });
  });

  it('survives corrupt stored data', () => {
    const cache = createAnalysisCache(memoryStorage({ [ANALYSIS_STORAGE_KEY]: '{nope' }));
    expect(cache.get('t1')).toBeNull();
    cache.set('t1', { bpm: 120, offset: 0 });
    expect(cache.get('t1')).toEqual({ bpm: 120, offset: 0 });
  });

  it('ignores stored entries that are the wrong shape', () => {
    const cache = createAnalysisCache(memoryStorage({ [ANALYSIS_STORAGE_KEY]: JSON.stringify({ a: { bpm: 'x' }, b: null, c: [1] }) }));
    expect(cache.get('a')).toBeNull();
    expect(cache.get('b')).toBeNull();
    expect(cache.get('c')).toBeNull();
  });

  it('refuses to store invalid analyses', () => {
    const storage = memoryStorage();
    const cache = createAnalysisCache(storage);
    cache.set('t1', { bpm: 0, offset: 0 });
    cache.set('t2', { bpm: NaN, offset: 0 });
    cache.set('t3', { bpm: 120, offset: Infinity });
    expect(storage.data[ANALYSIS_STORAGE_KEY]).toBeUndefined();
  });

  it('overwrites an existing entry', () => {
    const cache = createAnalysisCache(memoryStorage());
    cache.set('t1', { bpm: 120, offset: 0 });
    cache.set('t1', { bpm: 60, offset: 0.5 });
    expect(cache.get('t1')).toEqual({ bpm: 60, offset: 0.5 });
  });

  it('works with no storage and with storage that throws', () => {
    const none = createAnalysisCache(null);
    none.set('t1', { bpm: 120, offset: 0 });
    expect(none.get('t1')).toBeNull();
    const broken = createAnalysisCache({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } });
    expect(() => broken.set('t1', { bpm: 120, offset: 0 })).not.toThrow();
    expect(broken.get('t1')).toBeNull();
  });

  it('drops the oldest entries past the cap', () => {
    const storage = memoryStorage();
    const big: Record<string, { bpm: number; offset: number }> = {};
    for (let i = 0; i < 3000; i++) big[`old${i}`] = { bpm: 120, offset: 0 };
    storage.data[ANALYSIS_STORAGE_KEY] = JSON.stringify(big);
    const cache = createAnalysisCache(storage);
    cache.set('fresh', { bpm: 130, offset: 0 });
    expect(cache.get('old0')).toBeNull();
    expect(cache.get('old1')).not.toBeNull();
    expect(cache.get('fresh')).toEqual({ bpm: 130, offset: 0 });
  });
});
