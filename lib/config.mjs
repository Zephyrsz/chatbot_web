export const LINGX_ORIGIN = "https://lingx.cn";
export const DEFAULT_ENDPOINT = "wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue";
export const DEFAULT_QWEN_ENDPOINT = "wss://cn-beijing.maas.qwencloudapi.com/api-ws/v1/realtime?model=qwen-audio-3.1-realtime-flash";
export const INPUT_RATE = 16000;
export const OUTPUT_RATE = 24000;

function endpointHost(url) {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

/**
 * @param {Record<string, string | undefined>} env
 */
export function readConfig(env = {}) {
  const apiKey = env.DUPLEX_API_KEY?.trim() ?? "";
  const searchApiKey = env.DUPLEX_SEARCH_API_KEY?.trim() ?? "";
  return {
    host: env.HOST?.trim() || "0.0.0.0",
    port: Number.parseInt(env.PORT || "8020", 10),
    endpointUrl: env.DUPLEX_WSS_URL?.trim() || DEFAULT_ENDPOINT,
    apiKey,
    searchApiKey,
    model: env.DUPLEX_MODEL?.trim() || "1.2.6.1",
    speaker: env.DUPLEX_SPEAKER?.trim() || "zh_female_xiaohe_jupiter_bigtts",
    instructions: env.DUPLEX_INSTRUCTIONS?.trim() || "You are a creative assistant that helps with design tasks.",
    asrFormat: env.DUPLEX_ASR_FORMAT?.trim() || "pcm",
    ttsFormat: env.DUPLEX_TTS_FORMAT?.trim() || "pcm_s16le",
    ready: Boolean(apiKey),
    lingxApiKey: env.LINGX_API_KEY?.trim() || "",
    lingxVoice: env.LINGX_VOICE_CODE?.trim() || "",
    qwenApiKey: env.QWEN_API_KEY?.trim() || env.DASHSCOPE_API_KEY?.trim() || "",
    qwenEndpointUrl: env.QWEN_WSS_URL?.trim() || DEFAULT_QWEN_ENDPOINT,
    qwenModel: env.QWEN_MODEL?.trim() || "qwen-audio-3.1-realtime-flash",
    qwenVoice: env.QWEN_VOICE?.trim() || "longanqian_v3.1",
  };
}

/**
 * Values the browser is allowed to see. API keys stay on the server.
 * @param {ReturnType<typeof readConfig>} config
 */
export function publicConfig(config) {
  const doubao = {
    id: "doubao",
    ready: config.ready,
    model: config.model,
    speaker: config.speaker,
    instructions: config.instructions,
    endpointHost: endpointHost(config.endpointUrl),
  };
  const qwen = {
    id: "qwen",
    ready: Boolean(config.qwenApiKey),
    model: config.qwenModel,
    speaker: config.qwenVoice,
    instructions: config.instructions,
    endpointHost: endpointHost(config.qwenEndpointUrl),
  };
  const lingx = {
    id: "lingx",
    ready: Boolean(config.lingxApiKey),
    model: "harness",
    speaker: config.lingxVoice,
    endpointHost: endpointHost(LINGX_ORIGIN),
  };
  return {
    ready: doubao.ready || qwen.ready || lingx.ready,
    model: config.model,
    speaker: config.speaker,
    instructions: config.instructions,
    asrFormat: config.asrFormat,
    ttsFormat: config.ttsFormat,
    searchEnabled: Boolean(config.searchApiKey),
    endpointHost: doubao.endpointHost,
    inputRate: INPUT_RATE,
    outputRate: OUTPUT_RATE,
    providers: { doubao, qwen, lingx },
  };
}
