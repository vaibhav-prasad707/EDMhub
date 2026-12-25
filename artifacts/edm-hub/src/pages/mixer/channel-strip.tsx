import type { DeckSnapshot, MixerEngine } from '@/lib/mixer/engine';
import { Knob } from './knob';

export function ChannelStrip({ engine, deck, color }: { engine: MixerEngine; deck: DeckSnapshot; color: string }) {
  const { id } = deck;
  return (
    <div className="flex flex-1 flex-col items-center gap-3 border-2 border-foreground bg-card px-2 py-3" aria-label={`Channel ${id}`} data-testid={`channel-${id}`}>
      <span className="zine-label px-2 py-0.5 text-black" style={{ background: color }}>CH {id}</span>
      <Knob label="HI" value={deck.eq.high} onChange={v => engine.setEq(id, 'high', v)} testId={`knob-hi-${id}`} accent={color} />
      <Knob label="MID" value={deck.eq.mid} onChange={v => engine.setEq(id, 'mid', v)} testId={`knob-mid-${id}`} accent={color} />
      <Knob label="LOW" value={deck.eq.low} onChange={v => engine.setEq(id, 'low', v)} testId={`knob-low-${id}`} accent={color} />
      <Knob label="FILTER" value={deck.filter} onChange={v => engine.setFilter(id, v)} testId={`knob-filter-${id}`} accent={color} />
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={deck.volume}
        onChange={e => engine.setVolume(id, Number(e.target.value))}
        aria-label={`Channel ${id} volume`}
        className="h-28 accent-black dark:accent-white"
        style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
        data-testid={`fader-volume-${id}`}
      />
      <span className="zine-label">VOL</span>
    </div>
  );
}
