import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getGroups, getSchedule } from "./parser.mjs";
import { loadEnv } from "./env.mjs";

loadEnv();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, "..", "dist");
const PORT = Number(process.env.PORT || 8787);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

async function serveStatic(req, res, pathname) {
  let filePath = path.join(DIST, decodeURIComponent(pathname));
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403).end("Forbidden");
    return;
  }

  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = path.join(filePath, "index.html");
  } catch {
    filePath = path.join(DIST, "index.html");
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("not a file");
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": info.size,
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
    });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  if (url.pathname.startsWith("/api/")) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    if (req.method !== "GET") {
      sendJson(res, 405, { error: "Метод не поддерживается" });
      return;
    }

    try {
      if (url.pathname === "/api/groups") {
        const groups = await getGroups();
        sendJson(res, 200, { groups }, { "Cache-Control": "public, max-age=600" });
        return;
      }

      if (url.pathname === "/api/schedule") {
        const group = url.searchParams.get("group");
        const data = await getSchedule(group);
        sendJson(res, 200, data, { "Cache-Control": "public, max-age=120" });
        return;
      }

      if (url.pathname === "/api/health") {
        sendJson(res, 200, { ok: true, uptime: process.uptime() });
        return;
      }

      sendJson(res, 404, { error: "Неизвестный метод API" });
    } catch (error) {
      console.error("[api]", error);
      sendJson(res, error.status || 502, {
        error: error.status ? error.message : "Не удалось получить расписание с сайта вуза",
      });
    }
    return;
  }

  await serveStatic(req, res, url.pathname === "/" ? "/index.html" : url.pathname);
});

server.listen(PORT, () => {
  console.log(`API + статика: http://127.0.0.1:${PORT}`);
});

if (process.env.BOT_TOKEN && process.env.PUBLIC_URL) {
  const { startBot } = await import("./bot.mjs");
  startBot();
} else if (process.env.BOT_TOKEN) {
  console.warn("[bot] PUBLIC_URL не задан — бот выключен");
}
