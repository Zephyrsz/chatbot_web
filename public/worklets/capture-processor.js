class CaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = options.processorOptions ?? {};
    this.targetRate = opts.targetRate ?? 16000;
    this.frameSamples = opts.frameSamples ?? 320;
    this.ratio = sampleRate / this.targetRate;
    this.acc = 0;
    this.count = 0;
    this.pos = 0;
    this.frame = new Int16Array(this.frameSamples);
    this.frameIndex = 0;
  }

  emit() {
    let sum = 0;
    for (let i = 0; i < this.frame.length; i += 1) {
      const sample = this.frame[i] / 32768;
      sum += sample * sample;
    }
    const level = Math.min(1, Math.sqrt(sum / this.frame.length) * 4);
    const pcm = this.frame;
    this.frame = new Int16Array(this.frameSamples);
    this.frameIndex = 0;
    this.port.postMessage({ pcm, level }, [pcm.buffer]);
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel || this.ratio <= 0) return true;

    for (let i = 0; i < channel.length; i += 1) {
      this.acc += channel[i];
      this.count += 1;
      this.pos += 1;
      if (this.pos < this.ratio) continue;

      const averaged = this.acc / Math.max(1, this.count);
      const sample = Math.max(-1, Math.min(1, averaged));
      this.frame[this.frameIndex] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      this.frameIndex += 1;
      this.acc = 0;
      this.count = 0;
      this.pos -= this.ratio;
      if (this.frameIndex === this.frameSamples) this.emit();
    }
    return true;
  }
}

registerProcessor("capture-processor", CaptureProcessor);
