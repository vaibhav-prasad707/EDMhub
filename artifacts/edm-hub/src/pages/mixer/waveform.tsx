import { useEffect, useRef } from 'react';
import type { DeckId, MixerEngine } from '@/lib/mixer/engine';

type Props = {
  engine: MixerEngine;
  id: DeckId;
  peaks: Float32Array | null;
  duration: number;
  bpm: number | null;
  offset: number;
  color: string;
};

/** Waveform with the beat grid and a playhead. The playhead is drawn from the audio clock, not React state. */
export function Waveform({ engine, id, peaks, duration, bpm, offset, color }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useRef({ peaks, duration, bpm, offset, color });
  model.current = { peaks, duration, bpm, offset, color };

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let lastKey = '';
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const { peaks, duration, bpm, offset, color } = model.current;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(Math.round(el.clientWidth * dpr), 1);
      const h = Math.max(Math.round(el.clientHeight * dpr), 1);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; lastKey = ''; }
      const pos = engine.getPosition(id);
      const key = `${w}x${h}|${pos.toFixed(3)}|${bpm}|${offset}|${peaks?.length}|${color}`;
      if (key === lastKey) return;
      lastKey = key;
      const fg = getComputedStyle(el).color;
      ctx.clearRect(0, 0, w, h);
      if (!peaks || duration <= 0) return;
      const bins = peaks.length / 2;
      const mid = h / 2;
      const playedX = (pos / duration) * w;
      for (let x = 0; x < w; x++) {
        const b = Math.min(Math.floor((x / w) * bins), bins - 1);
        const top = mid - peaks[b * 2 + 1] * mid * 0.95;
        const bottom = mid - peaks[b * 2] * mid * 0.95;
        ctx.fillStyle = x < playedX ? color : fg;
        ctx.globalAlpha = x < playedX ? 1 : 0.55;
        ctx.fillRect(x, top, 1, Math.max(bottom - top, 1));
      }
      ctx.globalAlpha = 1;
      if (bpm) {
        const period = 60 / bpm;
        for (let n = 0, t = offset; t < duration; n++, t = offset + n * period) {
          const x = Math.round((t / duration) * w);
          ctx.fillStyle = fg;
          ctx.globalAlpha = n % 4 === 0 ? 0.9 : 0.3;
          ctx.fillRect(x, 0, n % 4 === 0 ? Math.max(dpr, 2) : 1, n % 4 === 0 ? h : h * 0.28);
        }
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = '#ff3b9d';
      ctx.fillRect(Math.round(playedX) - 1, 0, Math.max(Math.round(2 * dpr), 2), h);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [engine, id]);

  return (
    <canvas
      ref={canvas}
      className="h-24 w-full cursor-pointer touch-none border-2 border-foreground bg-background text-foreground"
      role="slider"
      aria-label={`Deck ${id} position`}
      aria-valuemin={0}
      aria-valuemax={100}
      onPointerDown={e => {
        const r = e.currentTarget.getBoundingClientRect();
        engine.seekFraction(id, (e.clientX - r.left) / r.width);
      }}
      data-testid={`waveform-${id}`}
    />
  );
}
