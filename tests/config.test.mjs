import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_ENDPOINT, publicConfig, readConfig } from "../lib/config.mjs";

test("public config hides both API keys", () => {
  const config = readConfig({
    DUPLEX_API_KEY: "secret-dialog",
    DUPLEX_SEARCH_API_KEY: "secret-search",
    DUPLEX_WSS_URL: DEFAULT_ENDPOINT,
  });
  const view = publicConfig(config);
  assert.equal(view.ready, true);
  assert.equal(view.searchEnabled, true);
  assert.equal(view.endpointHost, "openspeech.bytedance.com");
  assert.equal(view.inputRate, 16000);
  assert.equal(view.outputRate, 24000);
  assert.equal(JSON.stringify(view).includes("secret"), false);
});

test("qwen key stays on the server and marks only that provider ready", () => {
  const view = publicConfig(readConfig({ QWEN_API_KEY: "secret-qwen" }));
  assert.equal(view.ready, true);
  assert.equal(view.providers.doubao.ready, false);
  assert.equal(view.providers.qwen.ready, true);
  assert.equal(view.providers.qwen.model, "qwen-audio-3.1-realtime-flash");
  assert.equal(view.providers.qwen.speaker, "longanqian_v3.1");
  assert.equal(view.providers.qwen.endpointHost, "cn-beijing.maas.qwencloudapi.com");
  assert.equal(JSON.stringify(view).includes("secret"), false);
});

test("missing dialog key keeps the page offline", () => {
  const view = publicConfig(readConfig({}));
  assert.equal(view.ready, false);
  assert.equal(view.model, "1.2.6.1");
  assert.equal(view.speaker, "zh_female_xiaohe_jupiter_bigtts");
  assert.equal(view.ttsFormat, "pcm_s16le");
});
