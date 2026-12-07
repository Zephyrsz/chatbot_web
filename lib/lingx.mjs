import { WebSocket } from "ws";

import { LINGX_ORIGIN } from "./config.mjs";
const sessionsPath = "/api/open/v1/audio/full-assistant/sessions";
const retryableClose = new Set([1001, 1006, 1008, 1011, 1013, 4001]);

export async function lingxTicket({ apiKey, externalUserId, voiceCode, sessionId, signal }) {
  const url = new URL(sessionsPath, LINGX_ORIGIN);
  const headers = { Authorization: `Bearer ${apiKey}` };
  let body;
  if (sessionId) {
    url.pathname += `/${sessionId}/ticket`;
    url.searchParams.set("externalUserId", externalUserId);
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify({ externalUserId, voiceCode: voiceCode || undefined });
  }
  const response = await fetch(url, {
    method: sessionId ? "GET" : "POST",
    headers,
    body,
    redirect: "error",
    signal,
  });
  if (!response.ok) throw new Error(`Lingx session request failed (HTTP ${response.status})`);
  const { code, data } = await response.json();
  if (code !== 0 || !/^\d+$/.test(String(data?.sessionId)) ||
      (sessionId && String(data.sessionId) !== sessionId) ||
      typeof data.wsUrl !== "string" || typeof data.ticket !== "string" || !data.ticket) {
    throw new Error("Lingx returned an invalid session response");
  }
  const wsUrl = new URL(data.wsUrl, LINGX_ORIGIN);
  if (wsUrl.origin !== LINGX_ORIGIN || wsUrl.username || wsUrl.password ||
      wsUrl.pathname !== `${sessionsPath}/${data.sessionId}/ws`) {
    throw new Error("Lingx returned an invalid WebSocket path");
  }
  wsUrl.protocol = "wss:";
  wsUrl.searchParams.set("ticket", data.ticket);
  return { sessionId: String(data.sessionId), wsUrl };
}

export function bridgeLingx(client, options) {
  let upstream;
  let sessionId;
  let ready = false;
  let closing = false;
  let retried = false;
  const abort = new AbortController();

  function send(event) {
    if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(event));
  }

  function fail(message) {
    send({ type: "error", message });
    client.close();
  }

  async function connect() {
    const request = new AbortController();
    const cancelRequest = () => request.abort();
    const timeout = setTimeout(cancelRequest, 10000);
    abort.signal.addEventListener("abort", cancelRequest, { once: true });
    try {
      const ticket = await lingxTicket({
        ...options,
        sessionId,
        signal: request.signal,
      });
      if (abort.signal.aborted) return;
      sessionId = ticket.sessionId;
      upstream = new WebSocket(ticket.wsUrl, { handshakeTimeout: 10000, perMessageDeflate: false });
      // The close event handles transport failures. Error details can include the ticket URL.
      upstream.on("error", () => {});
      upstream.on("message", (data, binary) => {
        if (binary || client.readyState !== WebSocket.OPEN) return;
        const payload = data.toString();
        try {
          if (JSON.parse(payload)?.type === "session.updated") ready = true;
        } catch {
          return;
        }
        client.send(payload);
      });
      upstream.on("close", (code) => {
        ready = false;
        if (client.readyState !== WebSocket.OPEN) return;
        if (!closing && !retried && retryableClose.has(code)) {
          retried = true;
          send({ type: "lingx.reconnecting" });
          void connect();
          return;
        }
        if (closing || code === 1000) client.close(1000);
        else fail(`Lingx disconnected (WebSocket ${code})`);
      });
    } catch (error) {
      if (!abort.signal.aborted) {
        const message = /^Lingx /.test(error.message) ? error.message : "Could not connect to Lingx";
        fail(message);
      }
    } finally {
      clearTimeout(timeout);
      abort.signal.removeEventListener("abort", cancelRequest);
    }
  }

  client.on("message", (data, binary) => {
    if (binary || closing) return;
    const payload = data.toString();
    let event;
    try {
      event = JSON.parse(payload);
    } catch {
      return;
    }
    if (event?.type === "session.close") {
      closing = true;
      if (upstream?.readyState === WebSocket.OPEN) upstream.send(payload);
      else client.close();
    } else if (ready && upstream?.readyState === WebSocket.OPEN && event?.type === "input_audio_buffer.append") {
      upstream.send(payload);
    }
  });
  client.on("error", () => client.terminate());
  client.on("close", () => {
    abort.abort();
    upstream?.close();
  });
  void connect();
}
