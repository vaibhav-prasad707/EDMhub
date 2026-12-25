import { clamp, type LoopRegion } from './beatmath';
import { eqGainDb, faderGain, filterFrequencies } from './mixmath';
import { Transport } from './transport';

export type DeckId = 'A' | 'B';
export type EqBand = 'low' | 'mid' | 'high';

/** The bits of SoundTouchNode the deck uses, so tests can stand in for it. */
export interface StretchNodeLike extends AudioNode {
  playbackRate: AudioParam;
  pitch: AudioParam;
  pitchSemitones: AudioParam;
}
export type StretchFactory = () => StretchNodeLike;

/**
 * One deck's audio path:
 *   source -> [time-stretch] -> low -> mid -> high -> high-pass -> low-pass -> channel gain -> crossfader gain
 * Position is tracked by a Transport, because sources are one-shot and their rate changes mid-song.
 */
export class Deck {
  readonly output: GainNode;
  private readonly entry: AudioNode;
  private readonly stretch: StretchNodeLike | null;
  private readonly eq: Record<EqBand, BiquadFilterNode>;
  private readonly highpass: BiquadFilterNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly channel: GainNode;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private transport: Transport | null = null;
  private region: LoopRegion | null = null;
  private loopEnabled = true;
  private rate = 1;
  private keyLock = true;
  private semitones = 0;

  /** Called when playback stops by itself because a non-looping song reached its end. */
  onEnded: () => void = () => {};

  constructor(private readonly ctx: AudioContext, readonly id: DeckId, makeStretch: StretchFactory | null) {
    const filter = (type: BiquadFilterType, frequency: number, q = 0.707) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = frequency;
      f.Q.value = q;
      return f;
    };
    this.stretch = makeStretch ? makeStretch() : null;
    this.eq = { low: filter('lowshelf', 200), mid: filter('peaking', 1000, 0.7), high: filter('highshelf', 3500) };
    this.highpass = filter('highpass', 20);
    this.lowpass = filter('lowpass', 20000);
    this.channel = ctx.createGain();
    this.output = ctx.createGain();
    const chain: AudioNode[] = [this.eq.low, this.eq.mid, this.eq.high, this.highpass, this.lowpass, this.channel, this.output];
    if (this.stretch) this.stretch.connect(this.eq.low);
    for (let i = 0; i < chain.length - 1; i++) chain[i].connect(chain[i + 1]);
    this.entry = this.stretch ?? this.eq.low;
  }

  get hasStretch(): boolean { return this.stretch !== null; }
  get loaded(): boolean { return this.buffer !== null; }
  get duration(): number { return this.buffer?.duration ?? 0; }
  get playing(): boolean { return this.transport?.isPlaying ?? false; }

  position(): number { return this.transport?.position(this.ctx.currentTime) ?? 0; }

  loadBuffer(buffer: AudioBuffer): void {
    this.stopSource();
    this.buffer = buffer;
    this.transport = new Transport(buffer.duration);
    this.transport.setRate(this.rate, this.ctx.currentTime);
    this.applyLoop();
  }

  unload(): void {
    this.stopSource();
    this.buffer = null;
    this.transport = null;
    this.region = null;
  }

  play(): void {
    const t = this.transport;
    if (!this.buffer || !t || t.isPlaying) return;
    const now = this.ctx.currentTime;
    if (!t.loopRegion && t.position(now) >= this.buffer.duration - 0.05) t.seek(0, now);
    this.startSource(t.position(now));
    t.play(now);
  }

  pause(): void {
    const t = this.transport;
    if (!t || !t.isPlaying) return;
    t.pause(this.ctx.currentTime);
    this.stopSource();
  }

  seek(pos: number): void {
    const t = this.transport;
    if (!t) return;
    const now = this.ctx.currentTime;
    t.seek(pos, now);
    if (t.isPlaying) this.startSource(t.position(now));
  }

  setRegion(region: LoopRegion | null): void {
    this.region = region;
    this.applyLoop();
  }

  setLoopEnabled(enabled: boolean): void {
    this.loopEnabled = enabled;
    this.applyLoop();
  }

  setRate(rate: number): void {
    this.rate = clamp(rate, 0.5, 2);
    this.transport?.setRate(this.rate, this.ctx.currentTime);
    this.applyRate();
  }

  setKeyLock(on: boolean): void {
    this.keyLock = on;
    this.applyRate();
  }

  setSemitones(n: number): void {
    this.semitones = clamp(Math.round(n), -12, 12);
    this.applyRate();
  }

  setEq(band: EqBand, value: number): void {
    this.eq[band].gain.value = eqGainDb(value);
  }

  setFilter(value: number): void {
    const { lowpass, highpass } = filterFrequencies(value);
    this.lowpass.frequency.value = lowpass;
    this.highpass.frequency.value = highpass;
  }

  setVolume(value: number): void {
    this.channel.gain.value = faderGain(value);
  }

  setCrossfadeGain(gain: number): void {
    this.output.gain.value = gain;
  }

  dispose(): void {
    this.unload();
    for (const node of [this.stretch, this.eq.low, this.eq.mid, this.eq.high, this.highpass, this.lowpass, this.channel, this.output]) {
      try { node?.disconnect(); } catch { /* already disconnected */ }
    }
  }

  private effectiveLoop(): LoopRegion | null {
    if (!this.loopEnabled || !this.buffer) return null;
    return this.region ?? { start: 0, end: this.buffer.duration };
  }

  private applyLoop(): void {
    const loop = this.effectiveLoop();
    this.transport?.setLoop(loop, this.ctx.currentTime);
    const src = this.source;
    if (src) {
      src.loop = loop !== null;
      if (loop) { src.loopStart = loop.start; src.loopEnd = loop.end; }
    }
  }

  // With key lock the stretcher cancels the pitch change the faster/slower source would cause; without
  // it the pitch follows the tempo like a record. Without a stretcher only the vinyl behaviour exists.
  private applyRate(): void {
    if (this.source) this.source.playbackRate.value = this.rate;
    const st = this.stretch;
    if (!st) return;
    st.playbackRate.value = this.rate;
    st.pitch.value = this.keyLock ? 1 : this.rate;
    st.pitchSemitones.value = this.semitones;
  }

  private startSource(pos: number): void {
    if (!this.buffer) return;
    this.stopSource();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    const loop = this.effectiveLoop();
    src.loop = loop !== null;
    if (loop) { src.loopStart = loop.start; src.loopEnd = loop.end; }
    src.playbackRate.value = this.rate;
    src.connect(this.entry);
    src.onended = () => {
      if (this.source !== src) return; // stopped on purpose
      this.source = null;
      const t = this.transport;
      if (t) { t.pause(this.ctx.currentTime); t.seek(0, this.ctx.currentTime); }
      this.onEnded();
    };
    this.source = src;
    this.applyRate();
    src.start(0, pos);
  }

  private stopSource(): void {
    const src = this.source;
    if (!src) return;
    this.source = null; // clear first so onended knows this stop was deliberate
    src.onended = null;
    try { src.stop(); } catch { /* never started */ }
    src.disconnect();
  }
}
