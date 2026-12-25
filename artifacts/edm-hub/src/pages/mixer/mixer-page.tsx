import { useEffect, useRef } from 'react';
import type { MixerEngine } from '@/lib/mixer/engine';
import { usePlayer } from '@/lib/player';
import { ChannelStrip } from './channel-strip';
import { DeckPanel } from './deck-panel';
import { TrackBrowser } from './track-browser';
import { useMixerEngine, useMixerSnapshot } from './use-mixer';

const COLOR_A = '#c7ff23';
const COLOR_B = '#ff3b9d';

function MasterMeter({ engine }: { engine: MixerEngine }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let shown = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      shown = Math.max(engine.getLevel(), shown * 0.9); // fast attack, slow release
      if (bar.current) bar.current.style.width = `${Math.min(shown, 1) * 100}%`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [engine]);
  return (
    <div className="w-full">
      <p className="zine-label mb-1">Master</p>
      <div className="h-3 border-2 border-foreground bg-background" role="meter" aria-label="Master level" aria-valuemin={0} aria-valuemax={1} data-testid="meter-master">
        <div ref={bar} className="h-full bg-[#ff793f]" style={{ width: 0 }} />
      </div>
    </div>
  );
}

function Mixer({ engine }: { engine: MixerEngine }) {
  const snap = useMixerSnapshot(engine);
  const player = usePlayer();
  const { A, B } = snap.decks;

  // The main player and the decks share the speakers, so starting one stops the other.
  const playerPlaying = player.playing;
  useEffect(() => { if (playerPlaying) engine.pauseAll(); }, [playerPlaying, engine]);
  const decksPlaying = A.playing || B.playing;
  useEffect(() => { if (decksPlaying && player.playing) player.toggle(); }, [decksPlaying, player]);

  return (
    <div className="space-y-6">
      {!snap.stretchAvailable && snap.ready && (
        <p className="border-2 border-foreground bg-[#ff793f] px-4 py-3 text-sm font-bold text-black" role="status" data-testid="banner-no-stretch">
          Time-stretching is not available in this browser. Tempo changes will shift the pitch, and key lock is off.
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_190px_1fr]">
        <DeckPanel engine={engine} deck={A} stretchAvailable={snap.stretchAvailable} color={COLOR_A} />
        <div className="order-first flex flex-col gap-4 lg:order-none" data-testid="mixer-center">
          <div className="flex gap-2"><ChannelStrip engine={engine} deck={A} color={COLOR_A} /><ChannelStrip engine={engine} deck={B} color={COLOR_B} /></div>
          <div className="ink-border bg-card p-3">
            <label htmlFor="crossfader" className="zine-label mb-2 flex justify-between"><span>A</span><span>Crossfader</span><span>B</span></label>
            <input id="crossfader" type="range" min={-1} max={1} step={0.01} value={snap.crossfader} onChange={e => engine.setCrossfader(Number(e.target.value))} onDoubleClick={() => engine.setCrossfader(0)} className="w-full accent-black dark:accent-white" data-testid="input-crossfader" />
            <div className="mt-3"><MasterMeter engine={engine} /></div>
          </div>
        </div>
        <DeckPanel engine={engine} deck={B} stretchAvailable={snap.stretchAvailable} color={COLOR_B} />
      </div>
      <TrackBrowser engine={engine} loaded={{ A: A.track?.id ?? null, B: B.track?.id ?? null }} />
    </div>
  );
}

export default function MixerPage() {
  const engine = useMixerEngine();
  const player = usePlayer();
  // Opening the mixer takes over the speakers from the main player.
  useEffect(() => { if (player.playing) player.toggle(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="mx-auto max-w-[1400px] px-5 py-8 md:px-9 md:py-12">
      <div className="animate-rise mb-8 flex flex-col justify-between gap-5 border-b-2 border-foreground pb-8 md:flex-row md:items-end">
        <div>
          <p className="zine-label mb-4 flex items-center gap-2"><span className="inline-block h-2 w-2 bg-[#c7ff23]" />Two decks / preview clips</p>
          <h1 className="display max-w-4xl text-6xl md:text-8xl">Mix it live.</h1>
          <p className="mt-5 max-w-xl text-base text-muted-foreground">Load two tracks, match their tempo, and blend them. The decks use the 30-second previews, so this is a live session: nothing is saved or exported.</p>
        </div>
      </div>
      {engine ? <Mixer engine={engine} /> : <p className="zine-label py-10 text-center">Warming up the decks...</p>}
    </div>
  );
}
