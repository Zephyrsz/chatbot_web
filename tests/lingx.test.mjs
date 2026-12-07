import assert from "node:assert/strict";
import test from "node:test";
import { publicConfig, readConfig } from "../lib/config.mjs";
import { createDialog } from "../lib/dialog.mjs";
import { lingxTicket } from "../lib/lingx.mjs";

test("only Lingx is ready and its key is absent from public configuration", () => {
  const config = publicConfig(readConfig({ LINGX_API_KEY: "private-lingx-key" }));
  assert.equal(config.ready, true);
  assert.equal(config.providers.lingx.ready, true);
  assert.equal(config.providers.doubao.ready, false);
  assert.equal(config.providers.qwen.ready, false);
  assert.equal(JSON.stringify(config).includes("private-lingx-key"), false);
});

test("Lingx uses the bearer key for HTTP and renews a ticket for the same session", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    json: async () => ({
      code: 0,
      data: { sessionId: 42, wsUrl: "/api/open/v1/audio/full-assistant/sessions/42/ws", ticket: "a&b" },
    }),
  }));
  const options = { apiKey: "private-lingx-key", externalUserId: "web.user-1", voiceCode: "lx_test" };
  const session = await lingxTicket(options);
  assert.equal(session.sessionId, "42");
  assert.equal(session.wsUrl.protocol, "wss:");
  assert.equal(session.wsUrl.searchParams.get("ticket"), "a&b");
  assert.equal(session.wsUrl.href.includes("private-lingx-key"), false);
  const [, create] = fetch.mock.calls[0].arguments;
  assert.equal(create.headers.Authorization, "Bearer private-lingx-key");
  assert.equal(create.method, "POST");
  assert.deepEqual(JSON.parse(create.body), { externalUserId: "web.user-1", voiceCode: "lx_test" });

  await lingxTicket({ ...options, sessionId: session.sessionId });
  const [url, renew] = fetch.mock.calls[1].arguments;
  assert.match(url.pathname, /\/42\/ticket$/);
  assert.equal(url.searchParams.get("externalUserId"), options.externalUserId);
  assert.equal(renew.method, "GET");
});

test("Lingx waits for configuration, then plays audio and clears interrupted responses by ID", () => {
  const dialog = createDialog({ provider: "lingx", sessionId: "local" });
  const ready = (type) => dialog.onEvent({ type }).filter((effect) => effect.type === "start-mic");
  assert.deepEqual(dialog.onOpen(), []);
  assert.equal(ready("session.created").length, 0);
  assert.equal(ready("session.updated").length, 1);
  assert.equal(ready("session.updated").length, 0);
  assert.equal(dialog.onEvent({ type: "response.audio.delta", response_id: "r1", delta: "AAAA" })
    .find((effect) => effect.type === "play").itemId, "r1");
  assert.deepEqual(
    dialog.onEvent({ type: "response.done", response: { id: "r1", status: "cancelled" } }).find((effect) => effect.type === "flush"),
    { type: "flush", itemId: "r1" },
  );
  assert.equal(dialog.onEvent({ type: "lingx.reconnecting" }).some((effect) => effect.type === "stop-mic"), true);
  assert.equal(ready("session.updated").length, 1);
  assert.equal(dialog.sessionCloseEvent().type, "session.close");
});
