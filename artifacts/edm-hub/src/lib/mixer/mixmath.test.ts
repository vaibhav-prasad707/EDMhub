import { describe, expect, it } from 'vitest';
import { computePeaks, crossfadeGains, EQ_KILL_DB, eqGainDb, faderGain, filterFrequencies } from './mixmath';

describe('crossfadeGains', () => {
  it('is all A on the left and all B on the right', () => {
    expect(crossfadeGains(-1).a).toBeCloseTo(1);
    expect(crossfadeGains(-1).b).toBeCloseTo(0);
    expect(crossfadeGains(1).a).toBeCloseTo(0);
    expect(crossfadeGains(1).b).toBeCloseTo(1);
  });
  it('keeps constant power across the whole travel', () => {
    for (let x = -1; x <= 1; x += 0.1) {
      const { a, b } = crossfadeGains(x);
      expect(a * a + b * b).toBeCloseTo(1, 6);
    }
  });
  it('is -3 dB each at the centre', () => {
    const { a, b } = crossfadeGains(0);
    expect(a).toBeCloseTo(Math.SQRT1_2);
    expect(b).toBeCloseTo(Math.SQRT1_2);
  });
  it('clamps out-of-range positions', () => {
    expect(crossfadeGains(5)).toEqual(crossfadeGains(1));
    expect(crossfadeGains(-5)).toEqual(crossfadeGains(-1));
  });
});

describe('eqGainDb', () => {
  it('is flat at the centre, boosts right and cuts left', () => {
    expect(eqGainDb(0)).toBe(0);
    expect(eqGainDb(1)).toBe(6);
    expect(eqGainDb(-0.5)).toBe(20 * -1);
  });
  it('fully kills the band at the far left', () => {
    expect(eqGainDb(-1)).toBe(EQ_KILL_DB);
  });
  it('clamps', () => {
    expect(eqGainDb(9)).toBe(6);
    expect(eqGainDb(-9)).toBe(EQ_KILL_DB);
  });
});

describe('filterFrequencies', () => {
  it('is fully open around the centre', () => {
    expect(filterFrequencies(0)).toEqual({ lowpass: 20000, highpass: 20 });
    expect(filterFrequencies(0.02)).toEqual({ lowpass: 20000, highpass: 20 });
  });
  it('sweeps a low-pass down on the left and leaves the high-pass open', () => {
    const f = filterFrequencies(-1);
    expect(f.lowpass).toBeCloseTo(100, 0);
    expect(f.highpass).toBe(20);
  });
  it('sweeps a high-pass up on the right and leaves the low-pass open', () => {
    const f = filterFrequencies(1);
    expect(f.highpass).toBeCloseTo(6000, 0);
    expect(f.lowpass).toBe(20000);
  });
  it('moves monotonically', () => {
    let last = Infinity;
    for (let v = -0.1; v >= -1; v -= 0.1) {
      const lp = filterFrequencies(v).lowpass;
      expect(lp).toBeLessThanOrEqual(last);
      last = lp;
    }
  });
});

describe('faderGain', () => {
  it('maps the ends exactly and tapers the middle', () => {
    expect(faderGain(0)).toBe(0);
    expect(faderGain(1)).toBe(1);
    expect(faderGain(0.5)).toBeCloseTo(0.25);
    expect(faderGain(2)).toBe(1);
    expect(faderGain(-1)).toBe(0);
  });
});

describe('computePeaks', () => {
  it('returns min/max pairs per bin', () => {
    const data = new Float32Array([0, 0.5, -0.25, 1, -1, 0.1, 0.2, -0.3]);
    const p = computePeaks(data, 4);
    expect(p.length).toBe(8);
    expect(Array.from(p)).toEqual([0, 0.5, -0.25, 1, -1, 0.10000000149011612, -0.30000001192092896, 0.20000000298023224]);
  });
  it('copes with more bins than samples', () => {
    const p = computePeaks(new Float32Array([0.5, -0.5]), 6);
    expect(p.length).toBe(12);
    expect(Math.max(...p)).toBe(0.5);
    expect(Math.min(...p)).toBe(-0.5);
  });
  it('returns silence for empty input', () => {
    expect(Array.from(computePeaks(new Float32Array(0), 3))).toEqual([0, 0, 0, 0, 0, 0]);
    expect(computePeaks(new Float32Array(4), 0).length).toBe(0);
  });
});
