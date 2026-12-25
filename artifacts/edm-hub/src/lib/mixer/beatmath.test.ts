import { describe, expect, it } from 'vitest';
import { alignedPosition, beatPhase, loopRegion, normalizeBpm, syncRatio } from './beatmath';

describe('normalizeBpm', () => {
  it('leaves a DJ-range tempo alone', () => {
    expect(normalizeBpm(128)).toBe(128);
    expect(normalizeBpm(174)).toBe(174);
  });
  it('folds half and double time into range', () => {
    expect(normalizeBpm(64)).toBe(128);
    expect(normalizeBpm(70)).toBe(140);
    expect(normalizeBpm(256)).toBe(128);
    expect(normalizeBpm(200)).toBe(100);
  });
  it('keeps fractional tempos', () => {
    expect(normalizeBpm(63.5)).toBeCloseTo(127, 5);
  });
  it('returns 0 for junk', () => {
    expect(normalizeBpm(0)).toBe(0);
    expect(normalizeBpm(-5)).toBe(0);
    expect(normalizeBpm(NaN)).toBe(0);
    expect(normalizeBpm(Infinity)).toBe(0);
  });
});

describe('beatPhase', () => {
  // 120 BPM = a beat every 0.5 s
  it('is 0 on a beat and grows through it', () => {
    expect(beatPhase(1.0, 120, 0)).toBeCloseTo(0);
    expect(beatPhase(1.125, 120, 0)).toBeCloseTo(0.25);
    expect(beatPhase(1.375, 120, 0)).toBeCloseTo(0.75);
  });
  it('respects the first-beat offset', () => {
    expect(beatPhase(0.2, 120, 0.2)).toBeCloseTo(0);
    expect(beatPhase(0.325, 120, 0.2)).toBeCloseTo(0.25);
  });
  it('wraps positions before the first beat into [0, 1)', () => {
    const p = beatPhase(0.1, 120, 0.2);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThan(1);
    expect(p).toBeCloseTo(0.8);
  });
});

describe('syncRatio', () => {
  it('is target over base for close tempos', () => {
    expect(syncRatio(128, 120)).toBeCloseTo(128 / 120);
    expect(syncRatio(120, 128)).toBeCloseTo(120 / 128);
  });
  it('uses half or double time when that is the smaller change', () => {
    expect(syncRatio(140, 70)).toBeCloseTo(1);
    expect(syncRatio(70, 140)).toBeCloseTo(1);
    expect(syncRatio(150, 70)).toBeCloseTo(150 / 140);
  });
  it('is 1 for unusable input', () => {
    expect(syncRatio(0, 120)).toBe(1);
    expect(syncRatio(120, NaN)).toBe(1);
  });
});

describe('alignedPosition', () => {
  const bpm = 120; // period 0.5
  it('lands on the target phase', () => {
    const pos = alignedPosition(3.3, bpm, 0.1, 0.5, 30);
    expect(beatPhase(pos, bpm, 0.1)).toBeCloseTo(0.5);
  });
  it('makes the smallest possible jump', () => {
    const current = 3.3;
    const pos = alignedPosition(current, bpm, 0.1, 0.5, 30);
    expect(Math.abs(pos - current)).toBeLessThanOrEqual(0.25 + 1e-9);
  });
  it('stays inside the clip at both ends', () => {
    expect(alignedPosition(0.05, bpm, 0, 0.9, 30)).toBeGreaterThanOrEqual(0);
    expect(alignedPosition(29.99, bpm, 0, 0.9, 30)).toBeLessThan(30);
  });
  it('does nothing sensible-breaking for a degenerate clip', () => {
    expect(alignedPosition(1, 120, 0, 0.5, 0)).toBe(0);
    expect(alignedPosition(5, 120, 0, 0.5, 0.2)).toBeLessThanOrEqual(0.2);
  });
});

describe('loopRegion', () => {
  it('covers a whole number of beats from the first beat', () => {
    const r = loopRegion(30, 128, 0.1)!;
    const period = 60 / 128;
    expect(r.start).toBeCloseTo(0.1);
    expect((r.end - r.start) / period).toBeCloseTo(63);
    expect(r.end).toBeLessThanOrEqual(30);
  });
  it('is null when there is no usable grid', () => {
    expect(loopRegion(30, 0, 0)).toBeNull();
    expect(loopRegion(0, 128, 0)).toBeNull();
    expect(loopRegion(30, 128, NaN)).toBeNull();
  });
  it('is null when fewer than two beats fit', () => {
    expect(loopRegion(0.5, 120, 0)).toBeNull();
  });
});
