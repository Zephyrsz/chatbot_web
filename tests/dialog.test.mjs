import assert from "node:assert/strict";
import test from "node:test";
import { createDialog } from "../lib/dialog.mjs";

function dialog(greeting = "你好，\n我是豆包\n很高兴为你服务。") {
  return createDialog({
    sessionId: "local-1",
    model: "1.2.6.1",
    instructions: "hi",
    speaker: "zh_female_xiaohe_jupiter_bigtts",
    asrFormat: "pcm",
    ttsFormat: "pcm_s16le",
    greeting,
    newSpeechId: () => "speech-1",
  });
}

test("session.create matches the duplex demo audio contract", () => {
  const session = dialog();
  const [effect] = session.onOpen();
  const event = effect.event;
  assert.equal(event.type, "session.create");
  assert.equal(event.event_id, "event_1");
  assert.equal(event.session.id, "local-1");
  assert.equal(event.session.audio.input.format.type, "pcm");
  assert.equal(event.session.audio.input.format.rate, 16000);
  assert.equal(event.session.audio.output.format.type, "pcm_s16le");
  assert.equal(event.session.audio.output.format.rate, 24000);
  assert.equal(event.session.audio.output.voice, "zh_female_xiaohe_jupiter_bigtts");
  assert.equal(event.session.tools.length, 2);
  assert.equal(event.extension.dialog.location.city, "深圳");
  assert.equal("event_id" in { type: "input_audio_buffer.append", audio: "QQ==" }, false);
});

test("session.created sends the three-part greeting before the microphone starts", () => {
  const session = dialog();
  session.onOpen();
  const effects = session.onEvent({ type: "session.created", session: { id: "dialog-9" } });
  const sends = effects.filter((effect) => effect.type === "send").map((effect) => effect.event);
  assert.deepEqual(sends.map((event) => event.type), [
    "speech_text_buffer.append",
    "speech_text_buffer.append",
    "speech_text_buffer.commit",
  ]);
  assert.deepEqual(sends.map((event) => event.text), ["你好，", "我是豆包", "很高兴为你服务。"]);
  assert.equal(sends[0].speech_id, "speech-1");
  assert.equal(effects.at(-1).type, "start-mic");
  assert.equal(effects.find((effect) => effect.type === "status").dialogId, "dialog-9");
  assert.equal(effects.some((effect) => effect.type === "stop-mic"), false);
});

test("transcription.started clears playback and does not stop the microphone", () => {
  const session = dialog();
  session.onOpen();
  session.onEvent({ type: "session.created", session: { id: "dialog-9" } });
  const effects = session.onEvent({
    type: "conversation.item.input_audio_transcription.started",
    item_id: "item-1",
  });
  assert.equal(effects.some((effect) => effect.type === "flush"), true);
  assert.equal(effects.some((effect) => effect.type === "stop-mic"), false);
  assert.equal(effects.find((effect) => effect.type === "querying").value, true);
});

test("audio keeps playing after barge-in until a replacement suppresses it", () => {
  const session = dialog();
  session.onOpen();
  session.onEvent({ type: "session.created", session: { id: "dialog-9" } });
  session.onEvent({ type: "conversation.item.input_audio_transcription.started", item_id: "item-1" });
  const continued = session.onEvent({ type: "response.output_audio.delta", delta: "QQ==" });
  assert.equal(continued.find((effect) => effect.type === "play").audio, "QQ==");

  const plan = session.beginReplacement("这是干预回复，\n我来帮你换个说法。");
  assert.deepEqual(plan.events.map((event) => event.type), [
    "speech_text_buffer.replacement.append",
    "speech_text_buffer.replacement.commit",
  ]);
  const dropped = session.onEvent({ type: "response.output_audio.delta", delta: "QQ==" });
  assert.equal(dropped.some((effect) => effect.type === "play"), false);

  const other = session.onEvent({ type: "response.output_audio.started", tts_type: "default", response_id: "r0" });
  assert.equal(other.some((effect) => effect.type === "flush"), false);
  const resume = session.onEvent({
    type: "response.output_audio.started",
    tts_type: "chat_tts_text",
    response_id: "r1",
  });
  assert.equal(resume.some((effect) => effect.type === "flush"), true);
  const played = session.onEvent({ type: "response.output_audio.delta", delta: "QQ==" });
  assert.equal(played.find((effect) => effect.type === "play").audio, "QQ==");
});

test("response.canceled does not flush, and errors end the session", () => {
  const session = dialog("");
  session.onOpen();
  session.onEvent({ type: "session.created", session: { id: "dialog-9" } });
  const canceled = session.onEvent({ type: "response.canceled", event_id: "event_x" });
  assert.equal(canceled.some((effect) => effect.type === "flush"), false);

  const empty = session.onEvent({ type: "response.function_call_arguments.done", items: [] });
  assert.equal(empty.some((effect) => effect.type === "function-call"), false);

  const calls = session.onEvent({
    type: "response.function_call_arguments.done",
    items: [{ call_id: "c1", name: "detect_exit_intent", arguments: "{\"reason\":\"bye\"}" }],
  });
  assert.deepEqual(calls.find((effect) => effect.type === "function-call").items, [
    { callId: "c1", name: "detect_exit_intent", arguments: "{\"reason\":\"bye\"}" },
  ]);

  const failed = session.onEvent({ type: "error", error: { message: "bad key" } });
  assert.equal(failed.find((effect) => effect.type === "error").message, "bad key");
  assert.equal(failed.some((effect) => effect.type === "closed"), true);
});

test("qwen sends session.update, plays response.audio.delta, and does not close with a dialog event", () => {
  const session = createDialog({
    provider: "qwen",
    speaker: "longanqian",
    instructions: "用短句回答。",
    newSpeechId: () => "speech-q",
  });
  const opened = session.onOpen();
  const update = opened.find((effect) => effect.type === "send").event;
  assert.equal(update.type, "session.update");
  assert.deepEqual(update.session.modalities, ["text", "audio"]);
  assert.equal(update.session.voice, "longanqian");
  assert.equal(update.session.instructions, "用短句回答。");
  assert.equal(update.session.turn_detection.type, "server_vad");
  assert.equal(opened.some((effect) => effect.type === "start-mic"), true);
  assert.equal(opened.some((effect) => effect.event?.type === "session.create"), false);

  const barge = session.onEvent({ type: "input_audio_buffer.speech_started" });
  assert.equal(barge.some((effect) => effect.type === "flush"), true);
  assert.equal(barge.some((effect) => effect.type === "stop-mic"), false);

  const audio = session.onEvent({ type: "response.audio.delta", delta: "QQ==" });
  assert.equal(audio.some((effect) => effect.type === "log"), false);
  assert.equal(audio.find((effect) => effect.type === "play").audio, "QQ==");

  const you = session.onEvent({
    type: "conversation.item.input_audio_transcription.completed",
    transcript: "你是谁",
  });
  assert.equal(you.find((effect) => effect.type === "transcript").text, "你是谁");

  const mine = session.onEvent({
    type: "response.audio_transcript.done",
    transcript: "我是通义千问。",
  });
  assert.equal(mine.find((effect) => effect.type === "transcript").text, "我是通义千问。");
  assert.equal(session.beginReplacement("改口"), null);
  assert.equal(session.sessionCloseEvent(), null);
});

test("session.close carries the next event id", () => {
  const session = dialog("");
  session.onOpen();
  const event = session.sessionCloseEvent();
  assert.equal(event.type, "session.close");
  assert.equal(event.event_id, "event_2");
});
