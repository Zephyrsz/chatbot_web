import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import { publicConfig, readConfig } from "./lib/config.mjs";
import { bridgeLingx } from "./lib/lingx.mjs";
import { runVolcSearch } from "./lib/search.mjs";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(rootDir, "public");
const libDir = path.join(rootDir, "lib");
const config = readConfig(process.env);
const certFile = process.env.HTTPS_CERT_FILE || "";
const keyFile = process.env.HTTPS_KEY_FILE || "";

if ((certFile && !keyFile) || (!certFile && keyFile)) {
  throw new Error("Set both HTTPS_CERT_FILE and HTTPS_KEY_FILE to serve the page over HTTPS.");
}
if (certFile && (!existsSync(certFile) || !existsSync(keyFile))) {
  throw new Error("HTTPS certificate or key file does not exist.");
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
};

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(payload);
}

function readBody(request, limit = 65536) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function resolveStatic(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const underLib = decoded.startsWith("/lib/");
  const root = underLib ? libDir : publicDir;
  const relative = decoded === "/" ? "index.html" : (underLib ? decoded.slice("/lib/".length) : decoded.slice(1));
  if (!relative || relative.includes("\0")) return null;
  const full = path.resolve(root, relative);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (full !== root && !full.startsWith(rootWithSep)) return null;
  return full;
}

async function handleRequest(request, response) {
  const url = new URL(request.url || "/", "http://localhost");
  if (url.pathname === "/api/config" && request.method === "GET") {
    sendJson(response, 200, publicConfig(config));
    return;
  }
  if (url.pathname === "/api/search" && request.method === "POST") {
    try {
      const raw = await readBody(request);
      const payload = JSON.parse(raw || "{}");
      const text = await runVolcSearch(String(payload.arguments ?? ""), config.searchApiKey);
      sendJson(response, 200, { text });
    } catch (error) {
      console.error(`search route failed: ${error instanceof Error ? error.message : error}`);
      sendJson(response, 200, { text: "volc_search工具调用失败" });
    }
    return;
  }

  const filePath = resolveStatic(url.pathname);
  if (!filePath || !existsSync(filePath) || !statSync(filePath).isFile()) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }
  response.writeHead(200, {
    "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  createReadStream(filePath).pipe(response);
}

function onRequest(request, response) {
  handleRequest(request, response).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    if (!response.headersSent) {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("error");
    }
  });
}

const server = certFile
  ? createHttpsServer({ cert: readFileSync(certFile), key: readFileSync(keyFile) }, onRequest)
  : createHttpServer(onRequest);

const sockets = new WebSocketServer({ noServer: true });

function safeClose(socket, reason) {
  if (socket.readyState === WebSocket.OPEN) {
    socket.close(1000, String(reason || "").slice(0, 120));
  }
}

function upstreamTarget(provider) {
  if (provider === "qwen") {
    if (!config.qwenApiKey) return null;
    return {
      name: "qwen",
      url: config.qwenEndpointUrl,
      headers: { Authorization: `Bearer ${config.qwenApiKey}` },
    };
  }
  if (!config.apiKey) return null;
  return {
    name: "doubao",
    url: config.endpointUrl,
    headers: { "X-Api-Key": config.apiKey },
  };
}

server.on("upgrade", (request, socket, head) => {
  const url = new URL(request.url || "/", "http://localhost");
  if (url.pathname !== "/duplex") {
    socket.destroy();
    return;
  }
  const provider = url.searchParams.get("provider") || "doubao";
  if (provider === "lingx") {
    const externalUserId = url.searchParams.get("externalUserId") || "";
    const voiceCode = (url.searchParams.get("voiceCode") ?? config.lingxVoice).trim();
    if (!config.lingxApiKey || !/^[A-Za-z0-9._:-]{1,64}$/.test(externalUserId) || voiceCode.length > 64) {
      socket.end(`HTTP/1.1 ${config.lingxApiKey ? "400 Bad Request" : "401 Unauthorized"}\r\nConnection: close\r\n\r\n`);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (client) => {
      bridgeLingx(client, { apiKey: config.lingxApiKey, externalUserId, voiceCode });
    });
    return;
  }
  const target = upstreamTarget(provider);
  if (!target) {
    const missing = provider === "qwen" ? "QWEN_API_KEY" : "DUPLEX_API_KEY";
    socket.write(`HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\nMissing ${missing}\r\n`);
    socket.destroy();
    return;
  }

  sockets.handleUpgrade(request, socket, head, (client) => {
    const pending = [];
    let upstreamOpen = false;
    let upstream;
    try {
      upstream = new WebSocket(target.url, {
        headers: target.headers,
        perMessageDeflate: false,
        handshakeTimeout: 10000,
      });
    } catch (error) {
      client.send(JSON.stringify({
        type: "error",
        error: { message: error instanceof Error ? error.message : "invalid upstream url" },
      }));
      safeClose(client, "invalid upstream");
      return;
    }

    const fail = (message) => {
      console.error(`duplex upstream failed: ${message}`);
      if (client.readyState === WebSocket.OPEN) {
        client.send(JSON.stringify({ type: "error", error: { message } }));
      }
      safeClose(client, "upstream error");
      if (upstream.readyState === WebSocket.OPEN) upstream.close();
    };

    upstream.on("upgrade", (response) => {
      const logid = response.headers["x-tt-logid"];
      if (logid) console.log(`dialog server logid: ${logid}`);
    });

    upstream.on("open", () => {
      upstreamOpen = true;
      console.log(`duplex upstream connected: ${target.name} ${new URL(target.url).host}`);
      for (const payload of pending) upstream.send(payload);
      pending.length = 0;
    });

    upstream.on("message", (data, isBinary) => {
      if (client.readyState !== WebSocket.OPEN) return;
      client.send(isBinary ? data : data.toString());
    });

    upstream.on("error", (error) => fail(error.message || error.code || "upstream socket error"));
    upstream.on("close", (code, reason) => {
      if (!upstreamOpen) {
        const why = String(reason || "").slice(0, 120);
        console.error(`duplex upstream closed before open: ${target.name} ${code}${why ? ` ${why}` : ""}`);
      }
      safeClose(client, upstreamOpen ? "upstream closed" : "upstream handshake failed");
    });

    client.on("message", (data, isBinary) => {
      const payload = isBinary ? data : data.toString();
      if (upstream.readyState === WebSocket.OPEN) upstream.send(payload);
      else pending.push(payload);
    });
    client.on("close", () => {
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) {
        upstream.close();
      }
    });
    client.on("error", () => upstream.close());
  });
});

server.listen(config.port, config.host, () => {
  const protocol = certFile ? "https" : "http";
  console.log(`Duplex UI ready on ${protocol}://${config.host}:${config.port}`);
  console.log(`ByteDance: ${config.ready ? new URL(config.endpointUrl).host : "waiting for DUPLEX_API_KEY"}`);
  console.log(`Lingx: ${config.lingxApiKey ? "lingx.cn" : "waiting for LINGX_API_KEY"}`);
  console.log(`Qwen: ${config.qwenApiKey ? new URL(config.qwenEndpointUrl).host : "waiting for QWEN_API_KEY"}`);
});
