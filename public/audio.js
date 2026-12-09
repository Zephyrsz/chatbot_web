import { base64ToFloat32, base64ToPcm16, pcm16ToFloat32 } from "./lib/pcm.mjs";

const INPUT_RATE = 16000;
const INPUT_FRAME_SAMPLES = 320;

/**
 * Capture mic audio and emit PCM16 frames at 16 kHz.
 * @param {object} options
 * @param {boolean} options.echoCancellation
 * @param {(pcm: Int16Array) => void} options.onFrame
 * @param {(level: number) => void} options.onLevel
 */
export async function startMicCapture(options) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Microphone access is not available in this browser.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: options.echoCancellation,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const context = new AudioContext({ latencyHint: "interactive" });
  await context.audioWorklet.addModule("./worklets/capture-processor.js");
  const source = context.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(context, "capture-processor", {
    processorOptions: { targetRate: INPUT_RATE, frameSamples: options.frameSamples ?? INPUT_FRAME_SAMPLES },
  });
  const mute = context.createGain();
  mute.gain.value = 0;

  node.port.onmessage = (event) => {
    const pcm = event.data?.pcm;
    if (!(pcm instanceof Int16Array) || !pcm.length) return;
    options.onLevel?.(Number(event.data.level) || 0);
    options.onFrame(pcm);
  };

  source.connect(node);
  node.connect(mute);
  mute.connect(context.destination);
  await context.resume();

  return {
    stop() {
      node.port.onmessage = null;
      node.disconnect();
      source.disconnect();
      mute.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      context.close();
    },
  };
}

/**
 * Gapless PCM player. Flush stops audio already scheduled, which is the
 * browser equivalent of clearing the Python playback queue.
 */
export class PcmPlayer {
  /**
   * @param {object} options
   * @param {number} options.sampleRate
   * @param {string} options.format pcm_s16le or pcm
   * @param {(level: number) => void} [options.onLevel]
   */
  constructor(options) {
    this.sampleRate = options.sampleRate;
    this.format = options.format;
    this.onLevel = options.onLevel ?? null;
    this.context = null;
    this.nextTime = 0;
    this.sources = new Map();
    this.lead = 0.06;
    this.closed = false;
  }

  unlock() {
    if (this.closed) return;
    if (!this.context) {
      this.context = new AudioContext({ latencyHint: "interactive" });
    }
    if (this.context.state === "suspended") {
      this.context.resume();
    }
  }

  /**
   * @param {string} base64
   */
  enqueueBase64(base64, itemId) {
    if (this.closed || !base64) return;
    this.unlock();
    const floats = this.format === "pcm" ? base64ToFloat32(base64) : pcm16ToFloat32(base64ToPcm16(base64));
    if (!floats.length || !this.context) return;

    let sum = 0;
    for (let i = 0; i < floats.length; i += 1) {
      sum += floats[i] * floats[i];
    }
    this.onLevel?.(Math.min(1, Math.sqrt(sum / floats.length) * 4));

    const buffer = this.context.createBuffer(1, floats.length, this.sampleRate);
    buffer.getChannelData(0).set(floats);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);

    const now = this.context.currentTime;
    const start = Math.max(now + this.lead, this.nextTime || 0);
    source.start(start);
    this.nextTime = start + buffer.duration;
    this.sources.set(source, { itemId, end: this.nextTime });
    source.onended = () => this.sources.delete(source);
  }

  flush(itemId) {
    for (const [source, scheduled] of this.sources) {
      if (itemId && scheduled.itemId !== itemId) continue;
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
      this.sources.delete(source);
    }
    this.nextTime = Math.max(0, ...Array.from(this.sources.values(), (source) => source.end));
    this.onLevel?.(0);
  }

  close() {
    this.flush();
    this.closed = true;
    this.context?.close();
    this.context = null;
  }
}
