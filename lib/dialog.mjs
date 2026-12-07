import {
  argumentsText,
  errorMessage,
  sessionClose,
  sessionCreate,
  sessionUpdate,
  speechBufferEvents,
  speechParts,
} from "./protocol.mjs";

const REPLACEMENT_TTS = new Set(["chat_tts_text", "external_rag"]);

/**
 * Browser-side exchange loop from python3.7_duplex_demo DialogSession.
 * Mic upload is intentionally not gated here: the caller keeps sending audio
 * while assistant audio is playing. Playback is cleared when transcription starts.
 *
 * @param {object} options
 * @param {string} options.model
 * @param {string} options.instructions
 * @param {string} options.speaker
 * @param {string} options.asrFormat
 * @param {string} options.ttsFormat
 * @param {string} [options.greeting]
 * @param {string} [options.sessionId]
 * @param {() => string} [options.newSpeechId]
 */
export function createDialog(options) {
  let eventSerial = 0;
  const nextEventId = () => {
    eventSerial += 1;
    return `event_${eventSerial}`;
  };
  const newSpeechId = options.newSpeechId ?? (() => crypto.randomUUID());
  const sessionId = options.sessionId || crypto.randomUUID();
  const lingx = options.provider === "lingx";
  const qwen = options.provider === "qwen";

  const state = {
    phase: "idle",
    dialogId: "",
    greeted: false,
    replacing: false,
    querying: false,
    speaking: false,
    assistantItemId: "",
    userItemId: "",
  };

  function send(event) {
    return { type: "send", event };
  }

  return {
    get state() {
      return { ...state };
    },

    nextEventId,

    onOpen() {
      state.phase = "creating";
      if (lingx) return [];
      if (qwen) {
        state.phase = "live";
        state.greeted = true;
        return [
          send(sessionUpdate({
            speaker: options.speaker,
            instructions: options.instructions,
          })),
          { type: "status", status: "live" },
          { type: "start-mic" },
        ];
      }
      return [
        send(sessionCreate({
          eventId: nextEventId(),
          sessionId,
          model: options.model,
          instructions: options.instructions,
          speaker: options.speaker,
          asrFormat: options.asrFormat,
          ttsFormat: options.ttsFormat,
        })),
      ];
    },

    /**
     * @param {Record<string, any>} event
     */
    onEvent(event) {
      const type = event?.type;
      const effects = [];
      if (!type && (event?.message || event?.code)) {
        effects.push({ type: "log", message: String(event.code || "error") });
        effects.push({ type: "error", message: String(event.message || event.code) });
        effects.push({ type: "closed" });
        return effects;
      }
      if (type && type !== "response.output_audio.delta" && type !== "response.audio.delta") {
        effects.push({ type: "log", message: String(type) });
      }

      if (lingx && type === "lingx.reconnecting") {
        state.phase = "creating";
        state.greeted = false;
        state.speaking = false;
        return [
          { type: "flush" },
          { type: "speaking", value: false },
          { type: "stop-mic" },
          { type: "status", status: "connecting" },
        ];
      }
      if (lingx && type === "session.created") return effects;
      if (lingx && type === "session.updated" && !state.greeted) {
        state.greeted = true;
        effects.push({ type: "start-mic" });
      }
      if (lingx && type === "harness.line.queued") {
        effects.push({ type: "queue", position: event.position });
        return effects;
      }
      if (lingx && type === "harness.transcript.partial" && event.role === "user") {
        if (!state.userItemId) {
          state.userItemId = newSpeechId();
          effects.push({ type: "querying", value: true });
          effects.push({ type: "transcript", role: "user", itemId: state.userItemId, mode: "start" });
        }
        effects.push({ type: "transcript", role: "user", mode: "partial", text: String(event.text ?? "") });
        return effects;
      }
      if (lingx && (type === "harness.playback.clear" || type === "response.done")) {
        const responseId = event.response_id || event.response?.id;
        if (type === "harness.playback.clear" || event.response?.status === "cancelled") {
          effects.push({ type: "flush", itemId: responseId });
        }
        if (!responseId || responseId === state.assistantItemId) {
          state.speaking = false;
          effects.push({ type: "speaking", value: false });
        }
        return effects;
      }

      if (type === "session.created" || type === "session.updated") {
        const serverId = event.session?.id;
        if (serverId) state.dialogId = String(serverId);
        state.phase = "live";
        effects.push({ type: "status", status: "live", dialogId: state.dialogId });
        if (type === "session.created" && !state.greeted) {
          state.greeted = true;
          const parts = speechParts(options.greeting ?? "");
          if (parts.length) {
            effects.push(...speechBufferEvents(parts, nextEventId, newSpeechId()).map(send));
          }
          effects.push({ type: "start-mic" });
        }
        return effects;
      }

      if (type === "session.closed") {
        state.phase = "closed";
        effects.push({ type: "closed" });
        return effects;
      }

      if (type === "input_audio_buffer.speech_started" || type === "conversation.item.input_audio_transcription.started") {
        state.querying = true;
        state.assistantItemId = "";
        state.userItemId = String(event.item_id || newSpeechId());
        effects.push({ type: "flush" });
        effects.push({ type: "querying", value: true });
        effects.push({
          type: "transcript",
          role: "user",
          itemId: state.userItemId,
          mode: "start",
        });
        return effects;
      }

      if (type === "conversation.item.input_audio_transcription.delta") {
        effects.push({
          type: "transcript",
          role: "user",
          itemId: String(event.item_id || ""),
          mode: "delta",
          delta: String(event.delta ?? ""),
        });
        return effects;
      }

      if (type === "conversation.item.input_audio_transcription.completed") {
        state.querying = false;
        const itemId = String(event.item_id || state.userItemId || newSpeechId());
        state.userItemId = "";
        effects.push({ type: "querying", value: false });
        effects.push({
          type: "transcript",
          role: "user",
          itemId,
          mode: "done",
          text: String(event.transcript || event.text || ""),
        });
        return effects;
      }

      if (type === "conversation.item.input_audio_transcription.failed") {
        state.querying = false;
        effects.push({ type: "querying", value: false });
        effects.push({
          type: "transcript",
          role: "note",
          itemId: `asr-failed-${event.item_id || newSpeechId()}`,
          mode: "done",
          text: errorMessage(event.error ? event : { error: event.error || "语音转写失败。" }),
        });
        return effects;
      }

      if (type === "response.output_text.delta" || type === "response.audio_transcript.delta") {
        const itemId = String(event.response_id || event.item_id || state.assistantItemId || newSpeechId());
        state.assistantItemId = itemId;
        effects.push({
          type: "transcript",
          role: "assistant",
          itemId,
          mode: "delta",
          delta: String(event.delta ?? ""),
        });
        return effects;
      }

      if (type === "response.output_text.done" || type === "response.audio_transcript.done") {
        const itemId = String(event.response_id || event.item_id || state.assistantItemId || newSpeechId());
        state.assistantItemId = itemId;
        effects.push({
          type: "transcript",
          role: "assistant",
          itemId,
          mode: "done",
          text: String(event.transcript || event.text || ""),
        });
        return effects;
      }

      if (type === "response.output_audio.started") {
        if (state.replacing && REPLACEMENT_TTS.has(String(event.tts_type || ""))) {
          effects.push({ type: "flush" });
          state.replacing = false;
        }
        state.speaking = true;
        effects.push({ type: "speaking", value: true });
        return effects;
      }

      if (type === "response.output_audio.delta" || type === "response.audio.delta") {
        const audio = event.delta || event.audio;
        if (!state.replacing && audio) {
          const itemId = String(event.response_id || event.item_id || state.assistantItemId || newSpeechId());
          state.assistantItemId = itemId;
          if (!state.speaking) {
            state.speaking = true;
            effects.push({ type: "speaking", value: true });
          }
          effects.push({ type: "play", audio: String(audio), itemId });
        }
        return effects;
      }

      if (type === "response.output_audio.done" || type === "response.audio.done") {
        state.speaking = false;
        effects.push({ type: "speaking", value: false });
        return effects;
      }

      if (type === "response.function_call_arguments.done") {
        const items = Array.isArray(event.items) ? event.items : [];
        const calls = items.map((item) => ({
          callId: String(item?.call_id ?? ""),
          name: String(item?.name ?? ""),
          arguments: argumentsText(item?.arguments),
        }));
        if (calls.length) effects.push({ type: "function-call", items: calls });
        return effects;
      }

      if (type === "response.canceled") {
        return effects;
      }

      if (type === "error") {
        if (lingx && ["not_ready", "unsupported_field", "invalid_voice", "voice_failed", "invalid_event"]
          .includes(event.code ?? event.error?.code)) {
          effects.push({ type: "error", message: errorMessage(event) });
          return effects;
        }
        state.phase = "error";
        effects.push({ type: "error", message: errorMessage(event) });
        effects.push({ type: "closed" });
        return effects;
      }

      return effects;
    },

    /**
     * Sets the replacement suppress flag immediately. The caller waits, then sends events.
     * Playback already queued is cleared only when the replacement TTS actually starts.
     * @param {string} text
     * @returns {{ events: Array<Record<string, unknown>> } | null}
     */
    beginReplacement(text) {
      if (lingx || qwen || state.phase !== "live") return null;
      const parts = speechParts(text);
      if (!parts.length) return null;
      state.replacing = true;
      return {
        events: speechBufferEvents(parts, nextEventId, newSpeechId(), { replacement: true }),
      };
    },

    sessionCloseEvent() {
      state.phase = "closing";
      if (qwen) return null;
      return sessionClose(nextEventId());
    },
  };
}
