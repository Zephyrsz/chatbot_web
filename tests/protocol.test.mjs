import assert from "node:assert/strict";
import test from "node:test";
import { conversationItemCreate, inputAudioAppend, localToolOutput } from "../lib/protocol.mjs";

test("microphone append has audio and no event id", () => {
  assert.deepEqual(inputAudioAppend("YQ=="), {
    type: "input_audio_buffer.append",
    audio: "YQ==",
  });
});

test("tool results use the python conversation.item.create shape", () => {
  assert.deepEqual(conversationItemCreate("event_8", [{ callId: "c1", text: "退出成功" }]), {
    type: "conversation.item.create",
    event_id: "event_8",
    items: [{
      type: "message",
      role: "tool",
      call_id: "c1",
      content: [{ type: "input_text", text: "退出成功" }],
    }],
  });
  assert.equal(localToolOutput("detect_exit_intent", ""), "退出成功");
  assert.equal(localToolOutput("volc_search", "volcSearchAPIKey is required for volc_search"), "volcSearchAPIKey is required for volc_search");
  assert.equal(localToolOutput("unknown", ""), "unknown工具未注册");
});
