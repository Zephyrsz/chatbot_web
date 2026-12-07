/** PCM helpers shared by tests and the browser client. */

/**
 * Average samples down to the output rate. Matches the capture worklet.
 * @param {ArrayLike<number>} input
 * @param {number} inputRate
 * @param {number} outputRate
 * @returns {Float32Array}
 */
export function downsampleFloat(input, inputRate, outputRate) {
  if (outputRate <= 0 || inputRate <= 0) {
    throw new Error("Sample rate must be positive.");
  }
  if (outputRate === inputRate) {
    return Float32Array.from(input);
  }
  if (outputRate > inputRate) {
    throw new Error("Upsampling is not supported.");
  }

  const ratio = inputRate / outputRate;
  const out = [];
  let acc = 0;
  let count = 0;
  let pos = 0;

  for (let i = 0; i < input.length; i += 1) {
    acc += input[i];
    count += 1;
    pos += 1;
    if (pos < ratio) continue;
    out.push(count > 0 ? acc / count : 0);
    acc = 0;
    count = 0;
    pos -= ratio;
  }

  return Float32Array.from(out);
}

/**
 * @param {number} sample
 * @returns {number}
 */
export function floatSampleToInt16(sample) {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
}

/**
 * @param {ArrayLike<number>} float32
 * @returns {Int16Array}
 */
export function floatToPcm16(float32) {
  const out = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i += 1) {
    out[i] = floatSampleToInt16(float32[i]);
  }
  return out;
}

/**
 * @param {ArrayLike<number>} pcm16
 * @returns {Float32Array}
 */
export function pcm16ToFloat32(pcm16) {
  const out = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i += 1) {
    out[i] = pcm16[i] / 0x8000;
  }
  return out;
}

/**
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, Math.min(i + chunk, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * @param {string} base64
 * @returns {Uint8Array}
 */
export function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * @param {Int16Array} pcm16
 * @returns {string}
 */
export function pcm16ToBase64(pcm16) {
  const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  return bytesToBase64(bytes);
}

/**
 * Little-endian PCM16, matching the duplex demo wire format.
 * @param {string} base64
 * @returns {Int16Array}
 */
export function base64ToPcm16(base64) {
  const bytes = base64ToBytes(base64);
  const length = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = view.getInt16(i * 2, true);
  }
  return out;
}

/**
 * Little-endian float32 PCM used when tts_format is "pcm".
 * @param {string} base64
 * @returns {Float32Array}
 */
export function base64ToFloat32(base64) {
  const bytes = base64ToBytes(base64);
  const length = Math.floor(bytes.byteLength / 4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = view.getFloat32(i * 4, true);
  }
  return out;
}

/**
 * @param {string} base64
 * @returns {number}
 */
export function pcm16Rms(base64) {
  const pcm = base64ToPcm16(base64);
  if (!pcm.length) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = pcm[i] / 0x8000;
    sum += sample * sample;
  }
  return Math.min(1, Math.sqrt(sum / pcm.length) * 4);
}

function writeString(view, offset, value) {
  for (let i = 0; i < value.length; i += 1) {
    view.setUint8(offset + i, value.charCodeAt(i));
  }
}

/**
 * Build a browser-playable WAV from PCM16 base64 chunks.
 * @param {string[]} base64Chunks
 * @param {number} [sampleRate=16000]
 * @returns {string}
 */
export function createPcm16WavUrl(base64Chunks, sampleRate = 16000) {
  const chunks = base64Chunks.map(base64ToBytes);
  const dataLength = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, "data");
  view.setUint32(40, dataLength, true);

  const bytes = new Uint8Array(buffer, 44);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
}
