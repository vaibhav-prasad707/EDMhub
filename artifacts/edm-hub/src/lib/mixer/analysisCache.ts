// Remembers each track's detected BPM and first-beat offset, so reloading a track skips the analysis.
// Only this tiny metadata is stored; audio is never persisted.

export type TrackAnalysis = { bpm: number; offset: number };
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export const ANALYSIS_STORAGE_KEY = 'edmhub.mixer.analysis.v1';
const MAX_ENTRIES = 3000;

export interface AnalysisCache {
  get(trackId: string): TrackAnalysis | null;
  set(trackId: string, analysis: TrackAnalysis): void;
}

function valid(a: unknown): a is TrackAnalysis {
  const x = a as TrackAnalysis;
  return !!x && Number.isFinite(x.bpm) && x.bpm > 0 && Number.isFinite(x.offset);
}

export function createAnalysisCache(storage: StorageLike | null): AnalysisCache {
  const read = (): Record<string, TrackAnalysis> => {
    try {
      const raw = storage?.getItem(ANALYSIS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  };
  return {
    get(trackId) {
      const entry = read()[trackId];
      return valid(entry) ? entry : null;
    },
    set(trackId, analysis) {
      if (!storage || !valid(analysis)) return;
      const all = read();
      delete all[trackId]; // re-insert so the newest entry is last
      all[trackId] = { bpm: analysis.bpm, offset: analysis.offset };
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(keys.length - MAX_ENTRIES, 0))) delete all[k];
      try {
        storage.setItem(ANALYSIS_STORAGE_KEY, JSON.stringify(all));
      } catch {
        // storage full or blocked: the cache is only an optimisation
      }
    },
  };
}
