import { INPUT_RATE, OUTPUT_RATE } from "./config.mjs";

export const INPUT_FRAME_SAMPLES = 320;

const SEARCH_TOOL = "volc_search";
const EXIT_TOOL = "detect_exit_intent";

/**
 * Same tool list the Python duplex demo registers on session.create.
 * @returns {Array<Record<string, unknown>>}
 */
export function buildTools() {
  return [
    {
      type: "function",
      name: SEARCH_TOOL,
      description:
        "Search the internet for up-to-date information. Use this tool when the user asks for " +
        "current, factual, or web-based information. If the user's request depends on location, " +
        "such as nearby places, local weather, local news, traffic, restaurants, stores, hospitals, " +
        "events, or local services, and the location is not available in the conversation context, " +
        "do not call this tool. Ask the user for their city, district, address, or current location first.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "array" },
        },
        required: ["query"],
      },
    },
    {
      type: "function",
      name: EXIT_TOOL,
      description:
        "用于识别用户是否明确表达结束、退出当前对话的意图。仅当用户明确提出终止会话、" +
        "结束交互、关闭对话时，才可调用此工具。正向触发关键词包含但不限于：中文类（退出、结束、" +
        "关闭、不聊了、到此为止、终止对话、再见、拜拜、结束吧、挂了、退下、滚蛋、滚下去、停止对话、" +
        "结束聊天、退了、结束会话）、英文类（exit、close、end、quit、stop）。注意：用户仅切换话题、" +
        "暂停讨论、稍后再聊、吐槽抱怨但未明确要求结束对话时，严禁调用此工具。",
      parameters: {
        type: "object",
        properties: {
          reason: { type: "string" },
        },
        required: ["reason"],
      },
    },
  ];
}

/** Session extension copied from the Python client's build_session_config. */
export function buildExtension() {
  return {
    asr: { extra: {} },
    tts: { extra: {} },
    dialog: {
      location: {
        longitude: 114.305556,
        latitude: 22.62,
        city: "深圳",
        country: "中国",
        province: "广东省",
        district: "南山区",
        town: "深圳",
        country_code: "CN",
        address: "中国深圳市南山区",
      },
      extra: {
        audit_response: "抱歉，这个问题我无法回答，你可以换个其他话题，我会尽力为你提供帮助。",
        enable_loudness_norm: true,
        enable_music: false,
      },
    },
  };
}

/**
 * @param {object} options
 * @param {string} options.eventId
 * @param {string} options.sessionId
 * @param {string} options.model
 * @param {string} options.instructions
 * @param {string} options.speaker
 * @param {string} options.asrFormat
 * @param {string} options.ttsFormat
 */
export function sessionCreate(options) {
  return {
    type: "session.create",
    event_id: options.eventId,
    session: {
      id: options.sessionId,
      model: options.model,
      instructions: options.instructions,
      audio: {
        input: {
          format: { type: options.asrFormat, rate: INPUT_RATE },
        },
        output: {
          format: { type: options.ttsFormat, rate: OUTPUT_RATE },
          voice: options.speaker,
        },
      },
      tools: buildTools(),
    },
    extension: buildExtension(),
  };
}

/**
 * Aliyun Qwen realtime session, matching the DashScope duplex sample.
 * @param {object} options
 * @param {string} options.speaker
 * @param {string} [options.instructions]
 */
export function sessionUpdate(options) {
  const session = {
    modalities: ["text", "audio"],
    voice: options.speaker,
    turn_detection: {
      type: "server_vad",
      threshold: 0.5,
      silence_duration_ms: 500,
    },
  };
  if (options.instructions) session.instructions = options.instructions;
  return { type: "session.update", session };
}

/**
 * Mic frames omit event_id, matching RealtimeClient.input_audio_append.
 * @param {string} audio base64 PCM16 mono
 */
export function inputAudioAppend(audio) {
  return {
    type: "input_audio_buffer.append",
    audio,
  };
}

/**
 * @param {string} eventId
 */
export function sessionClose(eventId) {
  return { type: "session.close", event_id: eventId };
}

/**
 * Non-empty lines become speech buffer parts. All but the last are append, the last is commit.
 * @param {string} text
 * @returns {string[]}
 */
export function speechParts(text) {
  return text.split(/\n/).map((line) => line.trim()).filter(Boolean);
}

/**
 * @param {string[]} parts
 * @param {() => string} nextEventId
 * @param {string} speechId
 * @param {{ replacement?: boolean }} [options]
 */
export function speechBufferEvents(parts, nextEventId, speechId, options = {}) {
  if (!parts.length) return [];
  const appendType = options.replacement ? "speech_text_buffer.replacement.append" : "speech_text_buffer.append";
  const commitType = options.replacement ? "speech_text_buffer.replacement.commit" : "speech_text_buffer.commit";
  const body = (type, text) => ({
    type,
    event_id: nextEventId(),
    speech_id: speechId,
    text,
  });
  if (parts.length === 1) return [body(commitType, parts[0])];
  return [
    ...parts.slice(0, -1).map((part) => body(appendType, part)),
    body(commitType, parts[parts.length - 1]),
  ];
}

/**
 * @param {string} name
 * @param {string} searchText
 * @returns {string}
 */
export function localToolOutput(name, searchText) {
  if (name === EXIT_TOOL) return "退出成功";
  if (name === SEARCH_TOOL || name === "Search") return searchText;
  return `${name}工具未注册`;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function argumentsText(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") return JSON.stringify(value);
  return "";
}

/**
 * @param {string} eventId
 * @param {Array<{ callId: string, text: string }>} outputs
 */
export function conversationItemCreate(eventId, outputs) {
  return {
    type: "conversation.item.create",
    event_id: eventId,
    items: outputs.map((output) => ({
      type: "message",
      role: "tool",
      call_id: output.callId,
      content: [{ type: "input_text", text: output.text }],
    })),
  };
}

/**
 * @param {Record<string, unknown>} event
 * @returns {string}
 */
export function errorMessage(event) {
  const error = event?.error;
  if (typeof error === "string" && error) return error;
  if (error && typeof error === "object") {
    const record = /** @type {Record<string, unknown>} */ (error);
    if (typeof record.message === "string" && record.message) return record.message;
    return JSON.stringify(error);
  }
  if (typeof event?.message === "string" && event.message) return event.message;
  return "服务器返回错误。";
}

export function isSearchTool(name) {
  return name === SEARCH_TOOL || name === "Search";
}

export function isExitTool(name) {
  return name === EXIT_TOOL;
}
