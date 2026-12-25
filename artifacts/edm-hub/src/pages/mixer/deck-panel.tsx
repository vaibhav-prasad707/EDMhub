import { useEffect, useRef } from 'react';
import { Disc3, Pause, Play, Repeat, SkipBack, X, Zap } from 'lucide-react';
import type { DeckSnapshot, DeckId, MixerEngine } from '@/lib/mixer/engine';
import { Waveform } from './waveform';

type Props = { engine: MixerEngine; deck: DeckSnapshot; stretchAvailable: boolean; color: string };

function formatClock(seconds: number): string {
  const s = Math.max(seconds, 0);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

/** The running clock updates its own text node from the audio clock, so it never re-renders the deck. */
function Clock({ engine, id, duration }: { engine: MixerEngine; id: DeckId; duration: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (ref.current) ref.current.textContent = formatClock(engine.getPosition(id));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [engine, id]);
  return <span className="tabular-nums" data-testid={`text-clock-${id}`}><span ref={ref}>0:00.0</span> / {formatClock(duration)}</span>;
}

const btn = 'grid h-9 min-w-9 place-items-center border-2 border-foreground bg-background px-2 text-xs font-bold hover:bg-card disabled:opacity-40 aria-pressed:bg-primary aria-pressed:text-primary-foreground';

export function DeckPanel({ engine, deck, stretchAvailable, color }: Props) {
  const { id } = deck;
  const ready = deck.status === 'ready';
  const effectiveBpm = deck.bpm ? deck.bpm * (1 + deck.tempoPct / 100) : null;
  const tempoLabel = `${deck.tempoPct > 0 ? '+' : ''}${deck.tempoPct.toFixed(1)}%`;

  return (
    <section className="ink-border hard-shadow bg-card" style={{ borderTop: `9px solid ${color}` }} aria-label={`Deck ${id}`} data-testid={`deck-${id}`}>
      <div className="flex items-center gap-3 border-b-2 border-foreground px-4 py-3">
        <span className="display grid h-10 w-10 shrink-0 place-items-center border-2 border-foreground text-xl text-black" style={{ background: color }}>{id}</span>
        <div className="min-w-0 flex-1">
          {deck.track ? (
            <>
              <p className="truncate text-sm font-bold" data-testid={`text-deck-title-${id}`}>{deck.track.title}</p>
              <p className="truncate text-xs text-muted-foreground">{deck.track.artistName}</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Empty. Load a track from the browser below.</p>
          )}
        </div>
        {deck.track && <button className={btn} onClick={() => engine.unload(id)} aria-label={`Unload deck ${id}`} data-testid={`button-unload-${id}`}><X size={14} /></button>}
      </div>

      <div className="space-y-4 p-4">
        {deck.status === 'loading' && <p className="zine-label flex h-24 items-center justify-center gap-2 border-2 border-dashed border-foreground"><Disc3 size={14} className="animate-spin" />Loading preview...</p>}
        {deck.status === 'error' && <p className="zine-label flex h-24 items-center justify-center border-2 border-dashed border-foreground" role="alert">{deck.error}</p>}
        {deck.status === 'empty' && <div className="h-24 border-2 border-dashed border-foreground" />}
        {ready && <Waveform engine={engine} id={id} peaks={deck.peaks} duration={deck.duration} bpm={deck.bpm} offset={deck.offset} color={color} />}

        {ready && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button className={btn} onClick={() => engine.restart(id)} aria-label="Back to start" data-testid={`button-restart-${id}`}><SkipBack size={14} fill="currentColor" /></button>
              <button className={`${btn} h-11 w-14`} onClick={() => void engine.togglePlay(id)} aria-label={deck.playing ? 'Pause' : 'Play'} style={{ background: deck.playing ? color : undefined, color: deck.playing ? '#000' : undefined }} data-testid={`button-play-${id}`}>
                {deck.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
              </button>
              <button className={btn} aria-pressed={deck.loop} onClick={() => engine.setLoop(id, !deck.loop)} data-testid={`button-loop-${id}`} title="Loop the clip on whole beats"><Repeat size={14} className="mr-1" />LOOP</button>
              <button className={btn} aria-pressed={deck.synced} disabled={!deck.bpm} onClick={() => engine.sync(id)} data-testid={`button-sync-${id}`} title="Match the other deck's tempo and beat"><Zap size={14} className="mr-1" />SYNC</button>
              <span className="zine-label ml-auto"><Clock engine={engine} id={id} duration={deck.duration} /></span>
            </div>

            <div className="grid gap-3 border-t-2 border-foreground pt-3 sm:grid-cols-[auto_1fr]">
              <div className="flex items-end gap-4">
                <div>
                  <p className="zine-label text-muted-foreground">BPM</p>
                  <p className="display text-3xl tabular-nums" data-testid={`text-bpm-${id}`}>
                    {deck.analysis === 'pending' ? '...' : effectiveBpm ? effectiveBpm.toFixed(1) : '--'}
                  </p>
                  <p className="zine-label text-muted-foreground" data-testid={`text-analysis-${id}`}>
                    {deck.analysis === 'pending' ? 'ANALYSING' : deck.analysis === 'failed' ? 'NO BEAT FOUND' : deck.bpm ? `EST. ${deck.bpm.toFixed(1)} BASE` : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="zine-label mr-1 text-muted-foreground">GRID</span>
                <button className={btn} disabled={!deck.bpm} onClick={() => engine.scaleBpm(id, 0.5)} data-testid={`button-bpm-half-${id}`} aria-label="Halve BPM">1/2</button>
                <button className={btn} disabled={!deck.bpm} onClick={() => engine.scaleBpm(id, 2)} data-testid={`button-bpm-double-${id}`} aria-label="Double BPM">2x</button>
                <button className={btn} disabled={!deck.bpm} onClick={() => engine.adjustBpm(id, -0.1)} aria-label="BPM down 0.1">-.1</button>
                <button className={btn} disabled={!deck.bpm} onClick={() => engine.adjustBpm(id, 0.1)} aria-label="BPM up 0.1">+.1</button>
                <button className={btn} disabled={!deck.bpm} onClick={() => engine.nudgeGrid(id, -0.01)} aria-label="Move grid earlier 10 ms">&lt;</button>
                <button className={btn} disabled={!deck.bpm} onClick={() => engine.nudgeGrid(id, 0.01)} aria-label="Move grid later 10 ms">&gt;</button>
              </div>
            </div>

            <div className="space-y-2 border-t-2 border-foreground pt-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`tempo-${id}`} className="zine-label">Tempo <span className="tabular-nums" data-testid={`text-tempo-${id}`}>{tempoLabel}</span></label>
                <div className="flex gap-1">
                  {[8, 16].map(r => <button key={r} className={`${btn} h-7`} aria-pressed={deck.tempoRange === r} onClick={() => engine.setTempoRange(id, r)} data-testid={`button-range-${r}-${id}`}>+/-{r}%</button>)}
                  <button className={`${btn} h-7`} onClick={() => engine.setTempoPct(id, 0)} data-testid={`button-tempo-reset-${id}`}>RESET</button>
                </div>
              </div>
              <input id={`tempo-${id}`} type="range" className="w-full accent-black dark:accent-white" min={-deck.tempoRange} max={deck.tempoRange} step={0.1} value={deck.tempoPct} onChange={e => engine.setTempoPct(id, Number(e.target.value))} onDoubleClick={() => engine.setTempoPct(id, 0)} data-testid={`input-tempo-${id}`} />
              <div className="flex flex-wrap items-center gap-2">
                <button className={btn} aria-pressed={deck.keyLock} disabled={!stretchAvailable} onClick={() => engine.setKeyLock(id, !deck.keyLock)} title={stretchAvailable ? 'Keep the pitch when the tempo changes' : 'Time-stretching is not available in this browser'} data-testid={`button-keylock-${id}`}>KEY LOCK</button>
                <span className="zine-label ml-2">Key shift</span>
                <button className={btn} disabled={!stretchAvailable} onClick={() => engine.setPitch(id, deck.pitch - 1)} aria-label="Pitch down a semitone" data-testid={`button-pitch-down-${id}`}>-</button>
                <span className="zine-label w-10 text-center tabular-nums" data-testid={`text-pitch-${id}`}>{deck.pitch > 0 ? '+' : ''}{deck.pitch} st</span>
                <button className={btn} disabled={!stretchAvailable} onClick={() => engine.setPitch(id, deck.pitch + 1)} aria-label="Pitch up a semitone" data-testid={`button-pitch-up-${id}`}>+</button>
              </div>
            </div>
          </>
        )}
        {deck.notice && <p className="border-2 border-foreground bg-[#ff793f] px-3 py-2 text-xs font-bold text-black" role="status" data-testid={`text-notice-${id}`}>{deck.notice}</p>}
      </div>
    </section>
  );
}
