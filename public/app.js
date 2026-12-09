import { createPcm16WavUrl, pcm16ToBase64 } from "./lib/pcm.mjs";
import { conversationItemCreate, isSearchTool, localToolOutput } from "./lib/protocol.mjs";
import { createDialog } from "./lib/dialog.mjs";
import { PcmPlayer, startMicCapture } from "./audio.js";

const $ = (id) => document.getElementById(id);
const EQ_SCALES = [0.42, 0.65, 0.9, 0.58, 0.78, 0.48, 0.7, 0.36, 0.86, 0.56];

const els = {
  title: $("title"),
  lang: $("lang"),
  statusPill: $("status-pill"),
  statusText: $("status-text"),
  banner: $("banner"),
  metricEndpoint: $("metric-endpoint"),
  metricSession: $("metric-session"),
  metricMic: $("metric-mic"),
  metricOutput: $("metric-output"),
  mascotUser: $("mascot-user"),
  mascotAssistant: $("mascot-assistant"),
  userState: $("user-state"),
  assistantState: $("assistant-state"),
  liveUser: $("live-user"),
  liveAssistant: $("live-assistant"),
  livePlayer: $("live-player"),
  eqUser: $("eq-user"),
  eqAssistant: $("eq-assistant"),
  conversation: $("conversation"),
  turnCount: $("turn-count"),
  providerDoubao: $("provider-doubao"),
  providerQwen: $("provider-qwen"),
  providerLingx: $("provider-lingx"),
  greetingPanel: $("greeting-panel"),
  replacePanel: $("replace-panel"),
  call: $("call"),
  clear: $("clear"),
  searchNote: $("search-note"),
  instructions: $("instructions"),
  greeting: $("greeting"),
  aec: $("aec"),
  model: $("model"),
  speaker: $("speaker"),
  toggleReplace: $("toggle-replace"),
  replaceBody: $("replace-body"),
  replaceToggleLabel: $("replace-toggle-label"),
  replacement: $("replacement"),
  replace: $("replace"),
  toggleLog: $("toggle-log"),
  log: $("log"),
  logCount: $("log-count"),
  logToggleLabel: $("log-toggle-label"),
};

const STR = {
  zh: {
    title: "全双工语音对话",
    lang: "EN",
    html: "zh-CN",
    connected: "已连接 CONNECTED",
    offline: "未连接 OFFLINE",
    metricEndpoint: "端点 · Endpoint",
    metricSession: "会话 · Session",
    metricMic: "麦克风 · Mic",
    metricOutput: "输出音频 · Output",
    sessionIdle: "未连接",
    sessionConnecting: "会话连接中",
    sessionReady: "会话就绪",
    micIdle: "空闲",
    micLive: "采集中",
    micListening: "聆听中",
    outputWaiting: "等待中",
    outputReceived: "received",
    liveUserTitle: "正在聆听",
    liveAssistantTitle: "助手语音流",
    userRole: "你 · YOU",
    assistantRole: "语音助手 · AI",
    userState: "正在聆听 · LISTENING",
    assistantState: "正在播放 · SPEAKING",
    inputLevel: "输入电平",
    conversationTitle: "对话记录",
    userLegend: "你",
    assistantLegend: "语音助手",
    turns: (count) => `${count} 轮`,
    empty: "还没有完成的对话。",
    userPlaceholder: "启动通话后自然说话，实时转写会显示在这里。",
    assistantPlaceholder: "服务器返回语音后，文本和音频会显示在这里。",
    sessionTitle: "会话控制",
    start: "开始通话",
    hangup: "结束通话",
    cancel: "取消连接",
    clearHistory: "清空对话历史",
    confirmClear: "清空当前对话历史？",
    instructions: "系统提示词",
    greeting: "开场白",
    greetingHint: "一行一段。前面几行 append，最后一行 commit。",
    aec: "回声消除",
    model: "模型",
    speaker: "音色",
    replace: "改口",
    replaceHint: "通话中插入一句替换回复。新的语音开始前，后面的播放先不再入队。",
    sendReplace: "发送改口",
    expand: "展开 ▸",
    collapse: "收起 ▾",
    log: "开发者日志",
    logEmpty: "暂无事件。",
    needKey: "当前模型还没有 API Key。请检查对应的 .cfg 文件，然后重启服务。",
    wsFail: "WebSocket 连接失败。",
    dropped: "连接已断开。",
    secure: "请用 localhost 或 HTTPS 打开，浏览器才会允许麦克风。",
    badFormat: "当前只支持 pcm 上行，以及 pcm 或 pcm_s16le 下行。",
    micFail: "无法打开麦克风。",
    searchOff: "未配置搜索 Key。模型若调用搜索，会收到未配置说明。",
    searchOn: "搜索工具已配置。",
    peak: (value) => `峰值 ${value}%`,
    summary: (chunks, duration, bytes) => `${chunks} 段音频 · ${duration} · ${bytes}`,
    assistantGenerating: "正在生成回复…",
    assistantAudioReceived: "已收到语音助手音频。",
    userMeta: "你 · YOU",
    assistantMeta: "语音助手 · ASSISTANT",
    noteMeta: "工具 · TOOL",
  },
  en: {
    title: "Full-duplex voice",
    lang: "中文",
    html: "en",
    connected: "CONNECTED",
    offline: "OFFLINE",
    metricEndpoint: "Endpoint",
    metricSession: "Session",
    metricMic: "Mic",
    metricOutput: "Output",
    sessionIdle: "Offline",
    sessionConnecting: "Connecting",
    sessionReady: "Ready",
    micIdle: "Idle",
    micLive: "Capturing",
    micListening: "Listening",
    outputWaiting: "Waiting",
    outputReceived: "received",
    liveUserTitle: "Listening for speech",
    liveAssistantTitle: "Assistant audio stream",
    userRole: "YOU",
    assistantRole: "ASSISTANT",
    userState: "LISTENING",
    assistantState: "SPEAKING",
    inputLevel: "Input level",
    conversationTitle: "Conversation",
    userLegend: "You",
    assistantLegend: "Assistant",
    turns: (count) => `${count} turns`,
    empty: "No finished turns yet.",
    userPlaceholder: "After the call starts, speak naturally. Live transcript appears here.",
    assistantPlaceholder: "Assistant text and audio appear here when the server replies.",
    sessionTitle: "Session",
    start: "Start call",
    hangup: "End call",
    cancel: "Cancel",
    clearHistory: "Clear history",
    confirmClear: "Clear the current conversation history?",
    instructions: "Instructions",
    greeting: "Greeting",
    greetingHint: "One piece per line. Earlier lines are append, the last line is commit.",
    aec: "Echo cancellation",
    model: "Model",
    speaker: "Voice",
    replace: "Replacement",
    replaceHint: "Send a replacement line during a call. Later audio is not queued until the new speech starts.",
    sendReplace: "Send replacement",
    expand: "Expand ▸",
    collapse: "Collapse ▾",
    log: "Developer log",
    logEmpty: "No events yet.",
    needKey: "This model has no API key. Check its .cfg file and restart the service.",
    wsFail: "WebSocket connection failed.",
    dropped: "Connection closed.",
    secure: "Open this page on localhost or HTTPS, or the browser will block the microphone.",
    badFormat: "Only pcm uplink and pcm or pcm_s16le downlink are supported.",
    micFail: "Could not open the microphone.",
    searchOff: "Search key is not configured. A search tool call returns that explanation.",
    searchOn: "Search tool is configured.",
    peak: (value) => `peak ${value}%`,
    summary: (chunks, duration, bytes) => `${chunks} chunks · ${duration} · ${bytes}`,
    assistantGenerating: "Generating reply…",
    assistantAudioReceived: "Assistant audio received.",
    userMeta: "YOU",
    assistantMeta: "ASSISTANT",
    noteMeta: "TOOL",
  },
};

let lang = localStorage.getItem("duplex-lang") === "en" ? "en" : "zh";
let config = null;
let provider = "doubao";
let dialog = null;
let socket = null;
let mic = null;
let player = null;
let phase = "idle";
let querying = false;
let speaking = false;
let hangupRequested = false;
let micGeneration = 0;
let bannerKey = "";
let bannerText = "";
let showReplace = false;
let showLog = false;
let history = [];
let events = [];
let objectUrls = [];
let liveUser = "";
let liveAssistant = "";
let micLevel = 0;
let outputLevel = 0;
let outputPeak = 0;
let outputChunks = 0;
let outputSamples = 0;
let outputBytes = 0;
let liveOutputUrl = "";
let assistantChunks = [];
let userChunks = [];
let recordingUser = false;
let currentUserItemId = "";
let currentAssistantItemId = "";

function t(key, ...args) {
  const value = STR[lang][key];
  return typeof value === "function" ? value(...args) : value ?? key;
}

function nowLabel(date = new Date()) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0.0s";
  return `${seconds.toFixed(1)}s`;
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function makeId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function paintBanner() {
  const message = bannerKey ? t(bannerKey) : bannerText;
  els.banner.hidden = !message;
  els.banner.textContent = message || "";
}

function setBannerKey(key) {
  bannerKey = key || "";
  bannerText = "";
  paintBanner();
}

function setBannerText(message) {
  bannerKey = "";
  bannerText = message || "";
  paintBanner();
}

function rememberUrl(url) {
  if (url) objectUrls.push(url);
  return url;
}

function revokeUrls(urls) {
  for (const url of urls) URL.revokeObjectURL(url);
}

function buildEq(container, color, active, level) {
  container.replaceChildren();
  for (const [index, scale] of EQ_SCALES.entries()) {
    const bar = document.createElement("span");
    if (active) bar.className = "active";
    bar.style.setProperty("--bar-color", color);
    bar.style.setProperty("--bar-scale", String(Math.max(0.25, active ? scale * Math.max(level, 0.28) : scale * 0.45)));
    bar.style.animationDelay = `${-index * 0.13}s`;
    container.append(bar);
  }
}

function renderPlayer(target, { url, duration, chunks, active, peak }) {
  target.replaceChildren();
  if (url) {
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = url;
    target.append(audio);
  } else {
    const button = document.createElement("button");
    button.className = "play-button";
    button.type = "button";
    button.disabled = true;
    button.textContent = "▶";
    const track = document.createElement("div");
    track.className = "progress-track";
    track.setAttribute("aria-hidden", "true");
    const fill = document.createElement("span");
    fill.style.width = active ? "44%" : chunks ? "100%" : "8%";
    track.append(fill);
    target.append(button, track);
  }
  const durationNode = document.createElement("span");
  durationNode.className = "mono";
  durationNode.textContent = duration;
  target.append(durationNode);
  if (Number.isFinite(peak)) {
    const meta = document.createElement("span");
    meta.className = "player-meta";
    meta.textContent = t("peak", Math.round(peak * 100));
    target.append(meta);
  }
}

function pushEvent(type, detail = "") {
  events = [{ id: makeId("evt"), time: nowLabel(), type, detail }, ...events].slice(0, 80);
  renderLog();
}

function renderLog() {
  els.logCount.textContent = String(events.length);
  if (!showLog) return;
  els.log.replaceChildren();
  if (!events.length) {
    const empty = document.createElement("div");
    empty.className = "log-empty";
    empty.textContent = t("logEmpty");
    els.log.append(empty);
    return;
  }
  for (const item of events) {
    const row = document.createElement("div");
    row.className = "event-row";
    const time = document.createElement("time");
    time.textContent = item.time;
    const strong = document.createElement("strong");
    strong.textContent = item.type;
    row.append(time, strong);
    if (item.detail) {
      const span = document.createElement("span");
      span.textContent = item.detail;
      row.append(span);
    }
    els.log.append(row);
  }
}

function upsertHistory(id, role, text, meta = {}) {
  const existing = history.find((item) => item.id === id);
  if (existing) {
    Object.assign(existing, { text, ...meta, time: existing.time || nowLabel() });
  } else {
    history = [...history, { id, role, text, time: nowLabel(), ...meta }];
  }
  renderConversation();
}

function renderConversation() {
  const nearBottom = els.conversation.scrollHeight - els.conversation.scrollTop - els.conversation.clientHeight < 96;
  els.instructions.readOnly = provider === "lingx";
  els.model.readOnly = provider === "lingx";
  els.turnCount.textContent = t("turns", history.length);
  els.conversation.replaceChildren();
  if (!history.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = `<p>${t("empty")}</p>`;
    els.conversation.append(empty);
    return;
  }
  for (const item of history) {
    const article = document.createElement("article");
    article.className = `turn-row turn-row-${item.role === "note" ? "assistant" : item.role}`;
    const wrap = document.createElement("div");
    wrap.className = "turn-bubble-wrap";
    const meta = document.createElement("div");
    meta.className = "turn-meta";
    const who = document.createElement("span");
    who.textContent = item.role === "user" ? t("userMeta") : item.role === "note" ? t("noteMeta") : t("assistantMeta");
    const time = document.createElement("time");
    time.textContent = item.time;
    meta.append(who, time);
    const bubble = document.createElement("div");
    bubble.className = "turn-bubble";
    const text = document.createElement("p");
    text.textContent = item.text || (item.audioChunks ? t("assistantAudioReceived") : t("assistantGenerating"));
    bubble.append(text);
    if (item.audioUrl || item.audioChunks) {
      const audioWrap = document.createElement("div");
      audioWrap.className = "turn-audio";
      const playerNode = document.createElement("div");
      playerNode.className = "inline-player";
      renderPlayer(playerNode, {
        url: item.audioUrl,
        duration: formatDuration(item.audioDuration || 0),
        chunks: item.audioChunks || 0,
        active: Boolean(item.pending),
        peak: item.audioPeak,
      });
      audioWrap.append(playerNode);
      if (item.audioChunks) {
        const summary = document.createElement("span");
        summary.textContent = t(
          "summary",
          item.audioChunks,
          formatDuration(item.audioDuration || 0),
          formatBytes(item.audioBytes || 0)
        );
        audioWrap.append(summary);
      }
      bubble.append(audioWrap);
    }
    wrap.append(meta, bubble);
    article.append(wrap);
    els.conversation.append(article);
  }
  if (nearBottom) els.conversation.scrollTop = els.conversation.scrollHeight;
}

function applyLang() {
  document.documentElement.lang = t("html");
  document.title = t("title");
  els.title.textContent = t("title");
  els.lang.textContent = t("lang");
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    const key = node.dataset.i18n;
    if (key) node.textContent = t(key);
  });
  paintBanner();
  render();
  renderConversation();
  renderLog();
}

function connected() {
  return phase === "live" || phase === "connecting" || phase === "closing";
}

function selectedProvider() {
  return config?.providers?.[provider] || null;
}

function fillProviderFields() {
  const current = selectedProvider();
  if (!current) return;
  els.model.value = current.model || "";
  els.speaker.value = current.speaker || "";
}

function selectProvider(next) {
  if (connected() || next === provider) return;
  provider = next;
  localStorage.setItem("duplex-provider", provider);
  fillProviderFields();
  const current = selectedProvider();
  els.searchNote.hidden = provider !== "doubao";
  if (!current?.ready) setBannerKey("needKey");
  else if (bannerKey === "needKey") setBannerKey("");
  render();
}

function render() {
  const live = phase === "live";
  const current = selectedProvider();
  els.statusPill.className = `status-pill${live ? " status-pill-connected" : ""}`;
  els.statusText.textContent = live ? t("connected") : t("offline");
  els.metricEndpoint.textContent = current?.endpointHost || config?.endpointHost || "—";
  els.metricSession.textContent =
    phase === "live" ? t("sessionReady") : phase === "connecting" ? t("sessionConnecting") : t("sessionIdle");
  els.metricMic.textContent = querying ? t("micListening") : mic ? t("micLive") : t("micIdle");
  els.metricOutput.textContent = outputChunks
    ? `${formatDuration(outputSamples / (config?.outputRate || 24000))} ${t("outputReceived")}`
    : t("outputWaiting");

  els.liveUser.textContent = liveUser || t("userPlaceholder");
  els.liveAssistant.textContent = liveAssistant || t("assistantPlaceholder");
  els.mascotUser.classList.toggle("active", Boolean(mic) || querying);
  els.mascotAssistant.classList.toggle("active", speaking);
  els.userState.classList.toggle("active", Boolean(mic) || querying);
  els.assistantState.classList.toggle("active", speaking);
  buildEq(els.eqUser, "var(--user)", Boolean(mic) || querying, Math.max(0.28, micLevel));
  buildEq(els.eqAssistant, "var(--assistant)", speaking || outputChunks > 0, Math.max(0.3, outputLevel));
  renderPlayer(els.livePlayer, {
    url: liveOutputUrl,
    duration: formatDuration(outputSamples / (config?.outputRate || 24000)),
    chunks: outputChunks,
    active: speaking,
    peak: outputPeak,
  });

  els.call.textContent = phase === "live" ? t("hangup") : phase === "connecting" ? t("cancel") : t("start");
  els.call.disabled = phase === "closing" || (phase === "idle" && !current?.ready);
  els.providerDoubao.disabled = connected();
  els.providerQwen.disabled = connected();
  els.providerLingx.disabled = connected();
  els.providerDoubao.setAttribute("aria-pressed", provider === "doubao" ? "true" : "false");
  els.providerQwen.setAttribute("aria-pressed", provider === "qwen" ? "true" : "false");
  els.providerLingx.setAttribute("aria-pressed", String(provider === "lingx"));
  els.greetingPanel.hidden = provider !== "doubao";
  els.replacePanel.hidden = provider !== "doubao";
  els.replace.disabled = phase !== "live";
  els.replaceToggleLabel.textContent = showReplace ? t("collapse") : t("expand");
  els.logToggleLabel.textContent = showLog ? t("collapse") : t("expand");
  els.replaceBody.hidden = !showReplace;
  els.log.hidden = !showLog;
  for (const field of [els.instructions, els.model, els.speaker, els.greeting, els.aec]) {
    field.disabled = connected();
  }
  els.instructions.readOnly = provider === "lingx";
  els.model.readOnly = provider === "lingx";
  els.turnCount.textContent = t("turns", history.length);
}

function resetOutputAudio() {
  liveOutputUrl = "";
  outputChunks = 0;
  outputSamples = 0;
  outputBytes = 0;
  outputPeak = 0;
  outputLevel = 0;
  assistantChunks = [];
}

function finalizeAssistantAudio(itemId, text) {
  const rate = config?.outputRate || 24000;
  const id = itemId || currentAssistantItemId || makeId("assistant");
  const existing = history.find((item) => item.id === id);
  let audioUrl = existing?.audioUrl || "";
  if (assistantChunks.length) {
    audioUrl = rememberUrl(createPcm16WavUrl(assistantChunks, rate));
  }
  liveOutputUrl = audioUrl;
  upsertHistory(id, "assistant", text || liveAssistant || existing?.text || t("assistantAudioReceived"), {
    pending: false,
    audioUrl,
    audioChunks: outputChunks || existing?.audioChunks || 0,
    audioDuration: outputSamples ? outputSamples / rate : existing?.audioDuration || 0,
    audioBytes: outputBytes || existing?.audioBytes || 0,
    audioPeak: Math.max(outputPeak, existing?.audioPeak || 0),
  });
  assistantChunks = [];
  currentAssistantItemId = "";
  return audioUrl;
}

function finalizeUserAudio(itemId, text) {
  const rate = config?.inputRate || 16000;
  let audioUrl = "";
  let chunks = 0;
  let bytes = 0;
  let duration = 0;
  if (userChunks.length) {
    audioUrl = rememberUrl(createPcm16WavUrl(userChunks, rate));
    chunks = userChunks.length;
    bytes = userChunks.reduce((sum, chunk) => sum + Math.floor((chunk.length * 3) / 4), 0);
    duration = (bytes / 2) / rate;
  }
  upsertHistory(itemId || currentUserItemId || makeId("user"), "user", text || liveUser, {
    pending: false,
    audioUrl,
    audioChunks: chunks,
    audioDuration: duration,
    audioBytes: bytes,
  });
  userChunks = [];
  recordingUser = false;
}

function send(event) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(event));
  if (event.type !== "input_audio_buffer.append") pushEvent(`→ ${event.type}`);
  return true;
}

function applyEffect(effect) {
  if (effect.type === "send") send(effect.event);
  if (effect.type === "play") {
    try {
      player?.enqueueBase64(effect.audio, effect.itemId);
      assistantChunks.push(effect.audio);
      const pcmBytes = Math.floor((effect.audio.length * 3) / 4);
      const samples = Math.floor(pcmBytes / 2);
      outputChunks += 1;
      outputBytes += pcmBytes;
      outputSamples += samples;
      outputLevel = Math.min(1, 0.35 + samples / 48000);
      outputPeak = Math.max(outputPeak, outputLevel);
      if (effect.itemId) currentAssistantItemId = effect.itemId;
      else if (!currentAssistantItemId) currentAssistantItemId = makeId("assistant");
      upsertHistory(currentAssistantItemId, "assistant", liveAssistant || t("assistantGenerating"), {
        pending: true,
        audioChunks: outputChunks,
        audioDuration: outputSamples / (config?.outputRate || 24000),
        audioBytes: outputBytes,
        audioPeak: outputPeak,
      });
      render();
    } catch (error) {
      pushEvent("audio.decode", error instanceof Error ? error.message : String(error));
    }
  }
  if (effect.type === "flush") {
    player?.flush(effect.itemId);
    outputLevel = 0;
    render();
  }
  if (effect.type === "transcript") {
    if (effect.role === "user") {
      if (effect.mode === "start") {
        currentUserItemId = effect.itemId || makeId("user");
        liveUser = "";
        userChunks = [];
        recordingUser = true;
        render();
      }
      if (effect.mode === "partial") {
        liveUser = effect.text;
        render();
      }
      if (effect.mode === "delta") {
        liveUser += effect.delta || "";
        upsertHistory(effect.itemId || currentUserItemId || makeId("user"), "user", liveUser, { pending: true });
        render();
      }
      if (effect.mode === "done") {
        liveUser = effect.text || liveUser;
        finalizeUserAudio(effect.itemId || currentUserItemId, liveUser);
        currentUserItemId = "";
        liveUser = "";
        render();
      }
    }
    if (effect.role === "assistant") {
      if (effect.mode === "delta") {
        if (!currentAssistantItemId) currentAssistantItemId = effect.itemId || makeId("assistant");
        liveAssistant += effect.delta || "";
        upsertHistory(currentAssistantItemId, "assistant", liveAssistant, {
          pending: true,
          audioChunks: outputChunks,
          audioDuration: outputSamples / (config?.outputRate || 24000),
          audioBytes: outputBytes,
          audioPeak: outputPeak,
        });
        render();
      }
      if (effect.mode === "done") {
        liveAssistant = effect.text || liveAssistant;
        const itemId = currentAssistantItemId || effect.itemId;
        if (itemId) {
          upsertHistory(itemId, "assistant", liveAssistant, {
            pending: assistantChunks.length > 0,
            audioChunks: outputChunks,
            audioDuration: outputSamples / (config?.outputRate || 24000),
            audioBytes: outputBytes,
            audioPeak: outputPeak,
          });
        }
        render();
      }
    }
    if (effect.role === "note") {
      upsertHistory(effect.itemId || makeId("note"), "note", effect.text || "", { pending: false });
    }
  }
  if (effect.type === "querying") {
    querying = effect.value;
    if (effect.value) {
      if (assistantChunks.length || currentAssistantItemId) {
        finalizeAssistantAudio(currentAssistantItemId, liveAssistant || t("assistantAudioReceived"));
      }
      liveAssistant = "";
      resetOutputAudio();
    }
    render();
  }
  if (effect.type === "speaking") {
    speaking = effect.value;
    if (!effect.value && (assistantChunks.length || currentAssistantItemId)) {
      const audioUrl = finalizeAssistantAudio(currentAssistantItemId, liveAssistant || t("assistantAudioReceived"));
      const chunks = outputChunks;
      const samples = outputSamples;
      const bytes = outputBytes;
      const peak = outputPeak;
      resetOutputAudio();
      liveOutputUrl = audioUrl;
      outputChunks = chunks;
      outputSamples = samples;
      outputBytes = bytes;
      outputPeak = peak;
    }
    render();
  }
  if (effect.type === "status") {
    phase = effect.status;
    if (provider === "lingx" && phase === "live") setBannerKey("");
    render();
  }
  if (effect.type === "queue") setBannerText(lang === "zh" ? `聆芯排队中（位置 ${effect.position ?? "—"}）` : `Lingx queue position ${effect.position ?? "—"}`);
  if (effect.type === "error") setBannerText(effect.message);
  if (effect.type === "log") pushEvent(effect.message);
  if (effect.type === "closed") {
    hangupRequested = true;
    socket?.close();
  }
}

function handleEffects(effects) {
  for (const effect of effects) {
    if (effect.type === "start-mic") {
      void startMic();
      continue;
    }
    if (effect.type === "stop-mic") {
      stopMic();
      continue;
    }
    if (effect.type === "function-call") {
      void handleTools(effect.items);
      continue;
    }
    applyEffect(effect);
  }
}

async function requestSearch(argumentsText) {
  try {
    const response = await fetch("./api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ arguments: argumentsText }),
    });
    const payload = await response.json();
    return String(payload.text || "volc_search工具调用失败");
  } catch {
    return "volc_search工具调用失败";
  }
}

async function handleTools(items) {
  const current = dialog;
  const currentSocket = socket;
  if (!current || !currentSocket) return;
  const results = await Promise.all(items.map(async (item) => {
    const searchText = isSearchTool(item.name) ? await requestSearch(item.arguments) : "";
    return { callId: item.callId, name: item.name, text: localToolOutput(item.name, searchText) };
  }));
  if (currentSocket.readyState !== WebSocket.OPEN) return;
  const event = conversationItemCreate(current.nextEventId(), results);
  currentSocket.send(JSON.stringify(event));
  pushEvent(`→ ${event.type}`);
  upsertHistory(makeId("note"), "note", results.map((item) => `${item.name}：${item.text}`).join("\n"), { pending: false });
}

async function startMic() {
  const generation = ++micGeneration;
  try {
    const capture = await startMicCapture({
      echoCancellation: els.aec.checked,
      frameSamples: provider === "lingx" ? 1600 : undefined,
      onLevel: (level) => {
        micLevel = level;
        buildEq(els.eqUser, "var(--user)", true, Math.max(0.28, level));
        els.metricMic.textContent = querying ? t("micListening") : t("micLive");
      },
      onFrame: (pcm) => {
        if (generation !== micGeneration || phase !== "live" || !socket || socket.readyState !== WebSocket.OPEN) return;
        if (socket.bufferedAmount > 65536) return;
        const audio = pcm16ToBase64(pcm);
        if (recordingUser) userChunks.push(audio);
        send({ type: "input_audio_buffer.append", audio });
      },
    });
    if (generation !== micGeneration || hangupRequested) {
      capture.stop();
      return;
    }
    mic = capture;
    pushEvent("mic.start", "capturing");
    render();
  } catch (error) {
    setBannerText(error instanceof Error ? error.message : t("micFail"));
  }
}

function stopMic() {
  micGeneration += 1;
  mic?.stop();
  mic = null;
  micLevel = 0;
  recordingUser = false;
}

function resetCallState() {
  stopMic();
  player?.close();
  player = null;
  socket = null;
  dialog = null;
  querying = false;
  speaking = false;
  phase = "idle";
  liveUser = "";
  liveAssistant = "";
  resetOutputAudio();
  render();
}

function hangup() {
  if (phase === "idle" || hangupRequested) return;
  hangupRequested = true;
  phase = "closing";
  render();
  stopMic();
  player?.flush();
  if (socket?.readyState === WebSocket.OPEN && dialog) {
    const closeEvent = dialog.sessionCloseEvent();
    if (closeEvent) {
      send(closeEvent);
      const current = socket;
      window.setTimeout(() => current.close(), 3000);
      return;
    }
  }
  socket?.close();
  resetCallState();
}

function startCall() {
  const profile = selectedProvider();
  if (!profile?.ready || phase === "live" || phase === "connecting") return;
  const ttsFormat = provider === "lingx" ? "pcm_s16le" : config.ttsFormat;
  if (provider !== "lingx" && (config.asrFormat !== "pcm" || !["pcm", "pcm_s16le"].includes(ttsFormat))) {
    setBannerKey("badFormat");
    return;
  }
  if (!window.isSecureContext) {
    setBannerKey("secure");
    return;
  }

  setBannerKey("");
  events = [];
  hangupRequested = false;
  phase = "connecting";
  liveUser = "";
  liveAssistant = "";
  resetOutputAudio();
  render();
  renderLog();

  player = new PcmPlayer({
    sampleRate: config.outputRate,
    format: ttsFormat,
    onLevel: (level) => {
      outputLevel = level;
      buildEq(els.eqAssistant, "var(--assistant)", true, Math.max(0.3, level));
    },
  });
  player.unlock();

  dialog = createDialog({
    provider,
    model: els.model.value.trim() || profile.model,
    instructions: els.instructions.value.trim(),
    speaker: els.speaker.value.trim() || profile.speaker,
    asrFormat: config.asrFormat,
    ttsFormat: config.ttsFormat,
    greeting: provider === "doubao" ? els.greeting.value : "",
  });

  const params = new URLSearchParams({ provider });
  if (provider === "lingx") {
    let userId = localStorage.getItem("lingx-external-user-id");
    if (!userId) {
      userId = crypto.randomUUID();
      localStorage.setItem("lingx-external-user-id", userId);
    }
    params.set("externalUserId", userId);
    params.set("voiceCode", els.speaker.value.trim());
  }
  const url = new URL(`./duplex?${params}`, location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const current = new WebSocket(url);
  socket = current;
  current.binaryType = "arraybuffer";
  current.onopen = () => {
    if (socket !== current) return;
    pushEvent("socket.open", url);
    handleEffects(dialog.onOpen());
  };
  current.onmessage = (message) => {
    if (socket !== current || !dialog) return;
    const text = typeof message.data === "string" ? message.data : new TextDecoder().decode(message.data);
    let event;
    try {
      event = JSON.parse(text);
    } catch {
      return;
    }
    handleEffects(dialog.onEvent(event));
  };
  current.onerror = () => {
    if (socket !== current) return;
    setBannerKey("wsFail");
  };
  current.onclose = () => {
    if (socket !== current) return;
    if (!hangupRequested) setBannerKey("dropped");
    pushEvent("socket.close");
    resetCallState();
  };
}

async function sendReplacement() {
  const current = dialog;
  const currentSocket = socket;
  const plan = current?.beginReplacement(els.replacement.value);
  if (!plan || !currentSocket) return;
  els.replace.disabled = true;
  await new Promise((resolve) => window.setTimeout(resolve, 1000));
  if (socket !== currentSocket || currentSocket.readyState !== WebSocket.OPEN) return;
  for (const event of plan.events) send(event);
  render();
}

function clearHistory() {
  if (history.length && !window.confirm(t("confirmClear"))) return;
  revokeUrls(objectUrls);
  objectUrls = [];
  history = [];
  events = [];
  liveUser = "";
  liveAssistant = "";
  resetOutputAudio();
  renderConversation();
  renderLog();
  pushEvent("history.clear", "cleared");
  render();
}

async function boot() {
  applyLang();
  try {
    config = await fetch("./api/config").then((response) => response.json());
  } catch {
    config = { ready: false };
  }
  const saved = localStorage.getItem("duplex-provider");
  provider = ["doubao", "qwen", "lingx"].includes(saved) ? saved : "doubao";
  if (!config.providers?.[provider]?.ready) {
    provider = ["doubao", "qwen", "lingx"].find((id) => config.providers?.[id]?.ready) || "doubao";
  }
  els.instructions.value = config.instructions || "";
  fillProviderFields();
  els.searchNote.hidden = provider !== "doubao";
  els.searchNote.textContent = config.searchEnabled ? t("searchOn") : t("searchOff");
  if (!selectedProvider()?.ready) setBannerKey("needKey");
  if (!window.isSecureContext) setBannerKey("secure");
  render();
  renderConversation();
}

els.lang.addEventListener("click", () => {
  lang = lang === "zh" ? "en" : "zh";
  localStorage.setItem("duplex-lang", lang);
  els.searchNote.textContent = config?.searchEnabled ? t("searchOn") : t("searchOff");
  applyLang();
});

els.providerDoubao.addEventListener("click", () => selectProvider("doubao"));
els.providerQwen.addEventListener("click", () => selectProvider("qwen"));
els.providerLingx.addEventListener("click", () => selectProvider("lingx"));

els.call.addEventListener("click", () => {
  if (phase === "idle") startCall();
  else hangup();
});

els.clear.addEventListener("click", clearHistory);
els.replace.addEventListener("click", () => {
  void sendReplacement();
});
els.toggleReplace.addEventListener("click", () => {
  showReplace = !showReplace;
  render();
});
els.toggleLog.addEventListener("click", () => {
  showLog = !showLog;
  render();
  renderLog();
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && phase === "live") hangup();
});

boot();
