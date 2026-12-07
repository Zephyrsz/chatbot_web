import assert from "node:assert/strict";
import test from "node:test";
import { base64ToFloat32, base64ToPcm16, createPcm16WavUrl, downsampleFloat, floatToPcm16, pcm16ToBase64 } from "../lib/pcm.mjs";

test("downsamples 48 kHz frames into 16 kHz buckets", () => {
  const out = downsampleFloat([1, 0, 1, 0, 1, 0], 48000, 16000);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0] - 2 / 3) < 1e-6);
  assert.ok(Math.abs(out[1] - 1 / 3) < 1e-6);
});

test("pcm16 base64 roundtrip keeps little-endian samples", () => {
  const pcm = floatToPcm16([0, 1, -1]);
  const back = base64ToPcm16(pcm16ToBase64(pcm));
  assert.deepEqual([...back], [0, 32767, -32768]);
});

test("float32 base64 is little-endian", () => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, 0.5, true);
  const b64 = Buffer.from(bytes).toString("base64");
  const out = base64ToFloat32(b64);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-6);
});

test("createPcm16WavUrl builds a wav blob url", () => {
  const pcm = floatToPcm16([0, 0.5, -0.5]);
  const url = createPcm16WavUrl([pcm16ToBase64(pcm)], 24000);
  assert.match(url, /^blob:/);
  URL.revokeObjectURL(url);
});
