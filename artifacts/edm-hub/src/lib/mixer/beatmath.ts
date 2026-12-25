// Pure beat-grid maths for the mixer. Positions are in seconds of the *source buffer* (not wall-clock),
// so none of this depends on the playback rate.

export const BPM_MIN = 85;
export const BPM_MAX = 175;
export const TEMPO_RANGE_NORMAL = 8; // percent
export const TEMPO_RANGE_WIDE = 16;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Fold half/double-time readings (64 vs 128) into one DJ-friendly range. Returns 0 for junk input. */
export function normalizeBpm(bpm: number, min = BPM_MIN, max = BPM_MAX): number {
  if (!Number.isFinite(bpm) || bpm <= 0) return 0;
  let v = bpm;
  while (v < min) v *= 2;
  while (v > max) v /= 2;
  return v;
}

export function beatPeriod(bpm: number): number {
  return 60 / bpm;
}

/** Where `position` sits inside its beat, as 0 (on the beat) up to just under 1. */
export function beatPhase(position: number, bpm: number, offset: number): number {
  const beats = (position - offset) / beatPeriod(bpm);
  const frac = beats - Math.floor(beats);
  return frac >= 1 ? 0 : frac;
}

/**
 * Playback-rate ratio that makes a track of `baseBpm` run at `targetBpm`. Considers half and double time
 * as well, so 70 BPM against 140 BPM syncs at 1x rather than 2x.
 */
export function syncRatio(targetBpm: number, baseBpm: number): number {
  if (!(targetBpm > 0) || !(baseBpm > 0)) return 1;
  const r = targetBpm / baseBpm;
  return [r, r * 2, r / 2].reduce((best, c) => (Math.abs(Math.log(c)) < Math.abs(Math.log(best)) ? c : best));
}

/**
 * The position nearest to `current` that sits at `targetPhase` of its beat, so a deck can be nudged in
 * time with the other one using the smallest possible jump.
 */
export function alignedPosition(current: number, bpm: number, offset: number, targetPhase: number, duration: number): number {
  const period = beatPeriod(bpm);
  if (!(duration > 0) || !(period > 0) || period >= duration) return clamp(current, 0, Math.max(duration, 0));
  const k = Math.round((current - offset) / period - targetPhase);
  let pos = offset + (k + targetPhase) * period;
  while (pos < 0) pos += period;
  while (pos >= duration) pos -= period;
  return pos;
}

export type LoopRegion = { start: number; end: number };

/** A loop covering a whole number of beats, so the beat grid stays intact every time it wraps. */
export function loopRegion(duration: number, bpm: number, offset: number): LoopRegion | null {
  if (!(duration > 0) || !(bpm > 0) || !Number.isFinite(offset)) return null;
  const period = beatPeriod(bpm);
  const start = Math.max(offset, 0);
  const beats = Math.floor((duration - start) / period + 1e-9);
  if (beats < 2) return null;
  return { start, end: start + beats * period };
}
