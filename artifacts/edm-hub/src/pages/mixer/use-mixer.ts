import { useEffect, useState, useSyncExternalStore } from 'react';
import { MixerEngine, type MixerSnapshot } from '@/lib/mixer/engine';
import { browserDeps } from '@/lib/mixer/browserDeps';

/** Owns one engine (and its AudioContext) for as long as the mixer page is mounted. */
export function useMixerEngine(): MixerEngine | null {
  const [engine, setEngine] = useState<MixerEngine | null>(null);
  useEffect(() => {
    const e = new MixerEngine(browserDeps());
    setEngine(e);
    return () => { e.dispose(); setEngine(null); };
  }, []);
  return engine;
}

export function useMixerSnapshot(engine: MixerEngine): MixerSnapshot {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot);
}
