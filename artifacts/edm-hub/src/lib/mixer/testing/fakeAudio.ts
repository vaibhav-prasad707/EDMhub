// Just enough of the Web Audio API for the engine and deck to run under Node.
export class FakeParam { constructor(public value = 0) {} }

export class FakeNode {
  connections: FakeNode[] = [];
  disconnected = false;
  connect(node: FakeNode) { this.connections.push(node); return node; }
  disconnect() { this.disconnected = true; }
}

export class FakeGain extends FakeNode { gain = new FakeParam(1); }

export class FakeBiquad extends FakeNode {
  type = 'lowpass';
  frequency = new FakeParam(350);
  Q = new FakeParam(1);
  gain = new FakeParam(0);
}

export class FakeAnalyser extends FakeNode {
  fftSize = 2048;
  getFloatTimeDomainData(buf: Float32Array) { buf.fill(0); }
}

export class FakeStretch extends FakeNode {
  playbackRate = new FakeParam(1);
  pitch = new FakeParam(1);
  pitchSemitones = new FakeParam(0);
}

export class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = new FakeParam(1);
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  start(_when: number, offset: number) { this.startedAt = offset; }
  stop() { this.stopped = true; }
}

export class FakeContext {
  currentTime = 0;
  destination = new FakeNode();
  sources: FakeSource[] = [];
  closed = false;
  resumed = 0;
  createGain() { return new FakeGain() as unknown as GainNode; }
  createBiquadFilter() { return new FakeBiquad() as unknown as BiquadFilterNode; }
  createAnalyser() { return new FakeAnalyser() as unknown as AnalyserNode; }
  createBufferSource() {
    const s = new FakeSource();
    this.sources.push(s);
    return s as unknown as AudioBufferSourceNode;
  }
  async resume() { this.resumed++; }
  async close() { this.closed = true; }
}

export function fakeBuffer(duration: number, sampleRate = 100): AudioBuffer {
  const length = Math.round(duration * sampleRate);
  const data = new Float32Array(length).map((_, i) => Math.sin(i / 7));
  return { duration, sampleRate, length, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer;
}
