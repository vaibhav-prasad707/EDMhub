// Pure mapping from UI control values to audio parameters.
import { clamp } from './beatmath';

/** Equal-power crossfade: position -1 (all A) .. 1 (all B). The summed power stays constant. */
export function crossfadeGains(position: number): { a: number; b: number } {
  const t = (clamp(position, -1, 1) + 1) / 2;
  return { a: Math.cos((t * Math.PI) / 2), b: Math.sin((t * Math.PI) / 2) };
}

export const EQ_BOOST_DB = 6;
export const EQ_KILL_DB = -40;

/** EQ knob -1..1: boost up to +6 dB, cut down to a full kill at -1. */
export function eqGainDb(value: number): number {
  const v = clamp(value, -1, 1);
  return v >= 0 ? v * EQ_BOOST_DB : -v * EQ_KILL_DB;
}

export const FILTER_OPEN_LP = 20000;
export const FILTER_OPEN_HP = 20;

/** One DJ-style filter knob: left of centre sweeps a low-pass down, right of centre a high-pass up. */
export function filterFrequencies(value: number): { lowpass: number; highpass: number } {
  const v = clamp(value, -1, 1);
  const dead = 0.03;
  if (Math.abs(v) <= dead) return { lowpass: FILTER_OPEN_LP, highpass: FILTER_OPEN_HP };
  const t = (Math.abs(v) - dead) / (1 - dead);
  if (v < 0) return { lowpass: FILTER_OPEN_LP * Math.pow(100 / FILTER_OPEN_LP, t), highpass: FILTER_OPEN_HP };
  return { lowpass: FILTER_OPEN_LP, highpass: FILTER_OPEN_HP * Math.pow(6000 / FILTER_OPEN_HP, t) };
}

/** Channel fader 0..1 to gain, with a gentle taper so the bottom of the travel is usable. */
export function faderGain(value: number): number {
  const v = clamp(value, 0, 1);
  return v * v;
}

/** Min/max pairs per bin for drawing a waveform: [min0, max0, min1, max1, ...]. */
export function computePeaks(data: Float32Array, bins: number): Float32Array {
  const out = new Float32Array(Math.max(bins, 0) * 2);
  const n = data.length;
  if (n === 0 || bins <= 0) return out;
  for (let b = 0; b < bins; b++) {
    const start = Math.floor((b * n) / bins);
    const end = Math.max(Math.floor(((b + 1) * n) / bins), start + 1);
    let min = Infinity;
    let max = -Infinity;
    for (let i = start; i < end && i < n; i++) {
      const s = data[i];
      if (s < min) min = s;
      if (s > max) max = s;
    }
    out[b * 2] = min === Infinity ? 0 : min;
    out[b * 2 + 1] = max === -Infinity ? 0 : max;
  }
  return out;
}
