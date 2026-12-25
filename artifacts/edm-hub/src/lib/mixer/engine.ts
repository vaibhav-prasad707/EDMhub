import type { Track } from '@workspace/api-client-react';
import type { AnalysisCache } from './analysisCache';
import { alignedPosition, beatPhase, clamp, loopRegion, normalizeBpm, syncRatio, TEMPO_RANGE_NORMAL, TEMPO_RANGE_WIDE } from './beatmath';
import { Deck, type DeckId, type EqBand, type StretchFactory } from './deck';
import { isMixable } from './mixable';
import { computePeaks, crossfadeGains } from './mixmath';

export type { DeckId, EqBand } from './deck';

export interface EngineDeps {
  createContext: () => AudioContext;
  /** Registers the time-stretch worklet and returns a node factory, or null when it is unavailable. */
  createStretch: (ctx: AudioContext) => Promise<StretchFactory | null>;
  loadAudio: (ctx: AudioContext, url: string, signal: AbortSignal) => Promise<AudioBuffer>;
  analyze: (buffer: AudioBuffer) => Promise<{ bpm: number; offset: number }>;
  cache: AnalysisCache;
}

export interface DeckSnapshot {
  id: DeckId;
  track: Track | null;
  status: 'empty' | 'loading' | 'ready' | 'error';
  error: string | null;
  analysis: 'none' | 'pending' | 'done' | 'failed';
  bpm: number | null; // the track's own BPM (before any tempo change)
  offset: number; // seconds to the first beat
  duration: number;
  peaks: Float32Array | null;
  playing: boolean;
  tempoPct: number;
  tempoRange: number;
  keyLock: boolean;
  pitch: number; // semitones
  eq: Record<EqBand, number>;
  filter: number;
  volume: number;
  loop: boolean;
  synced: boolean;
  notice: string | null;
}

export interface MixerSnapshot {
  ready: boolean;
  stretchAvailable: boolean;
  crossfader: number;
  decks: Record<DeckId, DeckSnapshot>;
}

const other = (id: DeckId): DeckId => (id === 'A' ? 'B' : 'A');
const PEAK_BINS = 800;

function emptyDeck(id: DeckId): DeckSnapshot {
  return {
    id, track: null, status: 'empty', error: null, analysis: 'none', bpm: null, offset: 0, duration: 0, peaks: null,
    playing: false, tempoPct: 0, tempoRange: TEMPO_RANGE_NORMAL, keyLock: true, pitch: 0,
    eq: { low: 0, mid: 0, high: 0 }, filter: 0, volume: 1, loop: true, synced: false, notice: null,
  };
}

export class MixerEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuf: Float32Array<ArrayBuffer> | null = null;
  private readonly decks: Partial<Record<DeckId, Deck>> = {};
  private readonly loadTokens: Record<DeckId, number> = { A: 0, B: 0 };
  private readonly aborts: Partial<Record<DeckId, AbortController>> = {};
  private readonly listeners = new Set<() => void>();
  private snapshot: MixerSnapshot = {
    ready: false, stretchAvailable: false, crossfader: 0,
    decks: { A: emptyDeck('A'), B: emptyDeck('B') },
  };
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(private readonly deps: EngineDeps) {
    this.ready = this.init();
  }

  // ---- store -------------------------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): MixerSnapshot => this.snapshot;

  private commit(next: MixerSnapshot): void {
    this.snapshot = next;
    this.listeners.forEach(l => l());
  }

  private patch(id: DeckId, patch: Partial<DeckSnapshot>): void {
    this.commit({ ...this.snapshot, decks: { ...this.snapshot.decks, [id]: { ...this.snapshot.decks[id], ...patch } } });
  }

  // ---- setup -------------------------------------------------------------------------------------------

  private async init(): Promise<void> {
    const ctx = this.deps.createContext();
    this.ctx = ctx;
    let factory: StretchFactory | null = null;
    try {
      factory = await this.deps.createStretch(ctx);
    } catch {
      factory = null; // fall back to plain playback-rate (no key lock)
    }
    if (this.disposed) return;
    this.master = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.levelBuf = new Float32Array(this.analyser.fftSize);
    this.master.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    for (const id of ['A', 'B'] as const) {
      const deck = new Deck(ctx, id, factory);
      deck.output.connect(this.master);
      deck.onEnded = () => this.patch(id, { playing: false });
      this.decks[id] = deck;
    }
    this.applyCrossfader(this.snapshot.crossfader);
    this.commit({ ...this.snapshot, ready: true, stretchAvailable: factory !== null });
  }

  dispose(): void {
    this.disposed = true;
    for (const id of ['A', 'B'] as const) {
      this.aborts[id]?.abort();
      this.decks[id]?.dispose();
    }
    this.listeners.clear();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  // ---- loading -----------------------------------------------------------------------------------------

  async load(id: DeckId, track: Track): Promise<void> {
    if (!isMixable(track) || !track.previewUrl) {
      this.patch(id, { notice: 'This track has no preview that can be mixed.' });
      return;
    }
    const token = ++this.loadTokens[id];
    this.aborts[id]?.abort();
    const abort = new AbortController();
    this.aborts[id] = abort;
    await this.ready;
    const deck = this.decks[id];
    const ctx = this.ctx;
    if (!deck || !ctx || this.disposed) return;
    deck.unload();
    this.patch(id, {
      ...emptyDeck(id), track, status: 'loading', eq: this.snapshot.decks[id].eq, filter: this.snapshot.decks[id].filter,
      volume: this.snapshot.decks[id].volume, keyLock: this.snapshot.decks[id].keyLock,
    });
    try {
      const buffer = await this.deps.loadAudio(ctx, track.previewUrl, abort.signal);
      if (token !== this.loadTokens[id]) return; // a newer load replaced this one
      deck.loadBuffer(buffer);
      this.applyDeckSettings(id);
      this.patch(id, {
        status: 'ready', duration: buffer.duration, peaks: computePeaks(buffer.getChannelData(0), PEAK_BINS),
        analysis: 'pending',
      });
      await this.analyse(id, track, buffer, token);
    } catch (err) {
      if (token !== this.loadTokens[id] || (err as Error)?.name === 'AbortError') return;
      this.patch(id, { status: 'error', error: 'Could not load this preview.' });
    }
  }

  private async analyse(id: DeckId, track: Track, buffer: AudioBuffer, token: number): Promise<void> {
    const cached = this.deps.cache.get(track.id);
    let result = cached;
    if (!result) {
      try {
        const r = await this.deps.analyze(buffer);
        result = { bpm: normalizeBpm(r.bpm), offset: r.offset };
        if (!(result.bpm > 0)) result = null;
      } catch {
        result = null;
      }
      if (token !== this.loadTokens[id]) return;
      if (result) this.deps.cache.set(track.id, result);
    }
    if (token !== this.loadTokens[id]) return;
    if (!result) {
      this.patch(id, { analysis: 'failed', bpm: null });
      return;
    }
    this.patch(id, { analysis: 'done', bpm: result.bpm, offset: result.offset });
    this.decks[id]?.setRegion(loopRegion(buffer.duration, result.bpm, result.offset));
  }

  unload(id: DeckId): void {
    this.loadTokens[id]++;
    this.aborts[id]?.abort();
    this.decks[id]?.unload();
    this.patch(id, { ...emptyDeck(id), eq: this.snapshot.decks[id].eq, filter: this.snapshot.decks[id].filter, volume: this.snapshot.decks[id].volume });
  }

  private applyDeckSettings(id: DeckId): void {
    const deck = this.decks[id];
    const s = this.snapshot.decks[id];
    if (!deck) return;
    deck.setEq('low', s.eq.low);
    deck.setEq('mid', s.eq.mid);
    deck.setEq('high', s.eq.high);
    deck.setFilter(s.filter);
    deck.setVolume(s.volume);
    deck.setLoopEnabled(s.loop);
    deck.setKeyLock(s.keyLock);
    deck.setSemitones(s.pitch);
    deck.setRate(1 + s.tempoPct / 100);
  }

  // ---- transport ---------------------------------------------------------------------------------------

  async togglePlay(id: DeckId): Promise<void> {
    const deck = this.decks[id];
    if (!deck || !deck.loaded) return;
    if (deck.playing) {
      deck.pause();
      this.patch(id, { playing: false });
      return;
    }
    await this.ctx?.resume();
    if (this.snapshot.decks[id].synced) this.alignPhase(id);
    deck.play();
    this.patch(id, { playing: true });
  }

  pauseAll(): void {
    for (const id of ['A', 'B'] as const) {
      const deck = this.decks[id];
      if (deck?.playing) { deck.pause(); this.patch(id, { playing: false }); }
    }
  }

  anyPlaying(): boolean {
    return this.snapshot.decks.A.playing || this.snapshot.decks.B.playing;
  }

  seekFraction(id: DeckId, fraction: number): void {
    const deck = this.decks[id];
    if (deck?.loaded) deck.seek(clamp(fraction, 0, 1) * deck.duration);
  }

  /** Back to the start of the track (the first beat once analysed). */
  restart(id: DeckId): void {
    const deck = this.decks[id];
    if (deck?.loaded) deck.seek(0);
  }

  getPosition(id: DeckId): number { return this.decks[id]?.position() ?? 0; }

  /** Peak level of the master bus, 0..1, for the meter. */
  getLevel(): number {
    const a = this.analyser;
    const buf = this.levelBuf;
    if (!a || !buf) return 0;
    a.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
    return Math.min(peak, 1);
  }

  // ---- tempo, key, sync --------------------------------------------------------------------------------

  setTempoPct(id: DeckId, pct: number, manual = true): void {
    const s = this.snapshot.decks[id];
    const range = Math.abs(pct) > s.tempoRange ? TEMPO_RANGE_WIDE : s.tempoRange;
    const value = clamp(pct, -range, range);
    this.decks[id]?.setRate(1 + value / 100);
    this.patch(id, { tempoPct: value, tempoRange: range, notice: null, ...(manual ? { synced: false } : {}) });
  }

  setTempoRange(id: DeckId, range: number): void {
    const next = range >= TEMPO_RANGE_WIDE ? TEMPO_RANGE_WIDE : TEMPO_RANGE_NORMAL;
    const pct = clamp(this.snapshot.decks[id].tempoPct, -next, next);
    this.decks[id]?.setRate(1 + pct / 100);
    this.patch(id, { tempoRange: next, tempoPct: pct });
  }

  setKeyLock(id: DeckId, on: boolean): void {
    this.decks[id]?.setKeyLock(on);
    this.patch(id, { keyLock: on });
  }

  setPitch(id: DeckId, semitones: number): void {
    const n = clamp(Math.round(semitones), -12, 12);
    this.decks[id]?.setSemitones(n);
    this.patch(id, { pitch: n });
  }

  /** Match this deck's tempo to the other deck's current tempo and line the beats up. */
  sync(id: DeckId): void {
    const me = this.snapshot.decks[id];
    const them = this.snapshot.decks[other(id)];
    if (!me.bpm || !them.bpm) {
      this.patch(id, { notice: 'Sync needs a detected BPM on both decks.' });
      return;
    }
    const target = them.bpm * (1 + them.tempoPct / 100);
    const pct = (syncRatio(target, me.bpm) - 1) * 100;
    if (Math.abs(pct) > TEMPO_RANGE_WIDE) {
      this.patch(id, { notice: 'The BPM gap is too big to sync.' });
      return;
    }
    this.setTempoPct(id, pct, false);
    this.patch(id, { synced: true });
    this.alignPhase(id);
  }

  private alignPhase(id: DeckId): void {
    const me = this.snapshot.decks[id];
    const them = this.snapshot.decks[other(id)];
    const mine = this.decks[id];
    const theirs = this.decks[other(id)];
    if (!mine || !theirs || !theirs.playing || !me.bpm || !them.bpm) return;
    const phase = beatPhase(theirs.position(), them.bpm, them.offset);
    mine.seek(alignedPosition(mine.position(), me.bpm, me.offset, phase, mine.duration));
  }

  /** Fix a wrong half/double-time reading. */
  scaleBpm(id: DeckId, factor: 0.5 | 2): void {
    const s = this.snapshot.decks[id];
    if (!s.bpm || !s.track) return;
    this.applyGrid(id, s.bpm * factor, s.offset);
  }

  /** Fine-tune a BPM that was detected a fraction off (the detector only resolves whole BPMs). */
  adjustBpm(id: DeckId, delta: number): void {
    const s = this.snapshot.decks[id];
    if (!s.bpm || !s.track) return;
    this.applyGrid(id, clamp(Math.round((s.bpm + delta) * 100) / 100, 40, 300), s.offset);
  }

  /** Slide the beat grid, in seconds, when the detector put the first beat in the wrong place. */
  nudgeGrid(id: DeckId, seconds: number): void {
    const s = this.snapshot.decks[id];
    if (!s.bpm || !s.track) return;
    this.applyGrid(id, s.bpm, Math.max(s.offset + seconds, 0));
  }

  private applyGrid(id: DeckId, bpm: number, offset: number): void {
    const s = this.snapshot.decks[id];
    if (!s.track) return;
    this.deps.cache.set(s.track.id, { bpm, offset });
    this.decks[id]?.setRegion(loopRegion(s.duration, bpm, offset));
    this.patch(id, { bpm, offset, synced: false });
  }

  setLoop(id: DeckId, on: boolean): void {
    this.decks[id]?.setLoopEnabled(on);
    this.patch(id, { loop: on });
  }

  // ---- mixer -------------------------------------------------------------------------------------------

  setEq(id: DeckId, band: EqBand, value: number): void {
    const v = clamp(value, -1, 1);
    this.decks[id]?.setEq(band, v);
    const s = this.snapshot.decks[id];
    this.patch(id, { eq: { ...s.eq, [band]: v } });
  }

  setFilter(id: DeckId, value: number): void {
    const v = clamp(value, -1, 1);
    this.decks[id]?.setFilter(v);
    this.patch(id, { filter: v });
  }

  setVolume(id: DeckId, value: number): void {
    const v = clamp(value, 0, 1);
    this.decks[id]?.setVolume(v);
    this.patch(id, { volume: v });
  }

  setCrossfader(position: number): void {
    const x = clamp(position, -1, 1);
    this.applyCrossfader(x);
    this.commit({ ...this.snapshot, crossfader: x });
  }

  private applyCrossfader(x: number): void {
    const { a, b } = crossfadeGains(x);
    this.decks.A?.setCrossfadeGain(a);
    this.decks.B?.setCrossfadeGain(b);
  }
}
