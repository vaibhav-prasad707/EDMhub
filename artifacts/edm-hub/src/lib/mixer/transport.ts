import type { LoopRegion } from './beatmath';

/**
 * A deck's playhead. Audio sources are one-shot and their playback rate can change mid-song, so the
 * position is derived from an anchor (a known position at a known clock time) instead of being read back
 * from the source. The clock is passed in, which keeps this testable without Web Audio.
 */
export class Transport {
  private anchorPos = 0;
  private anchorTime = 0;
  private rate = 1;
  private playing = false;
  private loop: LoopRegion | null = null;

  constructor(readonly duration: number) {}

  get isPlaying(): boolean { return this.playing; }
  get playbackRate(): number { return this.rate; }
  get loopRegion(): LoopRegion | null { return this.loop; }

  position(now: number): number {
    if (!this.playing) return this.anchorPos;
    return this.wrap(this.anchorPos + (now - this.anchorTime) * this.rate);
  }

  /** Keeps a position inside the song, wrapping it into the loop when one is active. */
  wrap(pos: number): number {
    const loop = this.loop;
    if (loop && pos >= loop.end) {
      const len = loop.end - loop.start;
      return len > 0 ? loop.start + ((pos - loop.start) % len) : loop.start;
    }
    return Math.min(Math.max(pos, 0), this.duration);
  }

  play(now: number): void {
    if (this.playing) return;
    this.anchorTime = now;
    this.playing = true;
  }

  pause(now: number): void {
    if (!this.playing) return;
    this.anchorPos = this.position(now);
    this.playing = false;
  }

  seek(pos: number, now: number): void {
    this.anchorPos = this.wrap(pos);
    this.anchorTime = now;
  }

  setRate(rate: number, now: number): void {
    this.rebase(now);
    this.rate = rate;
  }

  setLoop(loop: LoopRegion | null, now: number): void {
    this.rebase(now);
    this.loop = loop;
    this.anchorPos = this.wrap(this.anchorPos);
  }

  private rebase(now: number): void {
    this.anchorPos = this.position(now);
    this.anchorTime = now;
  }
}
