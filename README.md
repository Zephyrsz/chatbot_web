# 全双工语音对话页

浏览器通话页。页面自己不跑语音识别、大模型或合成，只连接一个外部全双工 WSS。交换时序跟 `python3.7_duplex_demo` 一致。

现有三个目录仍然各干各的：

- `speech-to-speech` 是 VAD → STT → LLM → TTS 的级联服务。
- `pj_sts_demo` 是连那个级联服务的浏览器控制台。
- `pj_sts_ui` 管后台进程和连接，不负责说话。

这个目录是另一条链路：一个外部全双工模型，一条 WSS。会话面板可以在字节和通义千问之间切换，两条链路共用同一套通话页。

通义千问走 `session.update`，握手头是 `Authorization: Bearer`，密钥是 `QWEN_API_KEY`。麦克风仍是 16 kHz PCM16，播放 `response.audio.delta` 的 24 kHz PCM16。千问没有开场白和改口。

## 交换时序

1. 服务端用 `X-Api-Key` 拨上游。浏览器不能自己加这个头，所以密钥只留在 `duplex.env`。
2. 页面发送 `session.create`：上行 `pcm` / 16 kHz，下行 `pcm_s16le` / 24 kHz。
3. 收到 `session.created` 后，先把开场白拆成 `speech_text_buffer.append` / `commit`，再开麦克风。
4. 麦克风每 20 ms 送一帧 320 个 PCM16 样本，事件是 `input_audio_buffer.append`，没有 `event_id`。助手说话时麦克风不关。
5. `response.output_audio.delta` 按 24 kHz 连续播放。
6. `conversation.item.input_audio_transcription.started` 立刻清空还没播完的音频。这是打断，不是结束通话。
7. 工具调用按原 demo 回 `conversation.item.create`，`role` 为 `tool`。`detect_exit_intent` 回「退出成功」。搜索只在配置了 `DUPLEX_SEARCH_API_KEY` 时真正请求。
8. 挂断发 `session.close`，最多等 3 秒 `session.closed`。

改口按钮对应 demo 里的 `speech_text_buffer.replacement.*`：先不再把后续音频放进播放队列，等 `tts_type` 为 `chat_tts_text` 或 `external_rag` 的新语音开始时再清空队列。

## 启动

```bash
cp duplex.env.example duplex.env
# 填 DUPLEX_API_KEY 和 QWEN_API_KEY
./start.sh start
```

打开 `http://127.0.0.1:8020`。麦克风需要 localhost 或 HTTPS。

```bash
./start.sh status
./start.sh stop
npm test
```

外放时保持「回声消除」打开，避免扬声器声音被麦克风送回去。耳机可以关掉它，更接近 Python demo 的原始采集。
