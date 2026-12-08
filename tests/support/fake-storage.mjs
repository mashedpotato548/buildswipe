#!/usr/bin/env node
/**
 * A stand-in for the file storage, for tests only. It keeps files in a folder
 * and checks the same signatures as src/server/storage/local.ts: an upload
 * link accepts one path, one type and a maximum size until it expires; a
 * read link serves one path until it expires. Byte ranges are served, since
 * browsers ask for them to play a video.
 *
 *   LOCAL_STORAGE_DIR=… LOCAL_STORAGE_SECRET=… node tests/support/fake-storage.mjs [port]
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = { ".mp4": "video/mp4", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

const sign = (secret, parts) => createHmac("sha256", secret).update(parts.join("\n")).digest("base64url");
const same = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
};

export function createFakeStorage({ dir, secret }) {
  const fileOf = (key) => path.join(dir, ...key.split("/"));
  const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, PUT, OPTIONS", "access-control-allow-headers": "content-type" };

  return http.createServer(async (request, response) => {
    const send = (status, body = "", headers = {}) => {
      response.writeHead(status, { ...cors, ...headers });
      response.end(body);
    };
    try {
      const url = new URL(request.url ?? "/", "http://storage.test");
      if (request.method === "OPTIONS") return send(204);
      if (!url.pathname.startsWith("/files/")) return send(404);
      const key = decodeURIComponent(url.pathname.slice("/files/".length));
      if (!/^[a-z0-9][a-z0-9/._-]{0,200}$/.test(key) || key.includes("..")) return send(400);
      const exp = Number(url.searchParams.get("exp"));
      const sig = url.searchParams.get("sig") ?? "";
      if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return send(403, "expired");

      if (request.method === "PUT") {
        const max = Number(url.searchParams.get("max"));
        const type = url.searchParams.get("type") ?? "";
        if (!same(sig, sign(secret, ["put", key, exp, max, type]))) return send(403, "bad signature");
        if ((request.headers["content-type"] ?? "") !== type) return send(400, "content type not allowed");
        const chunks = [];
        let size = 0;
        for await (const chunk of request) {
          size += chunk.length;
          if (size > max) return send(413, "too large");
          chunks.push(chunk);
        }
        await mkdir(path.dirname(fileOf(key)), { recursive: true });
        await writeFile(fileOf(key), Buffer.concat(chunks));
        return send(200, JSON.stringify({ pathname: key }), { "content-type": "application/json" });
      }

      if (request.method === "GET" || request.method === "HEAD") {
        if (!same(sig, sign(secret, ["get", key, exp]))) return send(403, "bad signature");
        const found = await stat(fileOf(key)).catch(() => null);
        if (!found?.isFile()) return send(404);
        const base = { "content-type": TYPES[path.extname(key)] ?? "application/octet-stream", "accept-ranges": "bytes", "cache-control": "private, no-store" };
        const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
        if (range && (range[1] || range[2])) {
          const start = range[1] ? Number(range[1]) : Math.max(0, found.size - Number(range[2]));
          const end = range[1] && range[2] ? Math.min(Number(range[2]), found.size - 1) : found.size - 1;
          if (start > end || start >= found.size) return send(416, "", { "content-range": `bytes */${found.size}` });
          response.writeHead(206, { ...cors, ...base, "content-range": `bytes ${start}-${end}/${found.size}`, "content-length": end - start + 1 });
          if (request.method === "HEAD") return response.end();
          return createReadStream(fileOf(key), { start, end }).pipe(response);
        }
        response.writeHead(200, { ...cors, ...base, "content-length": found.size });
        if (request.method === "HEAD") return response.end();
        return createReadStream(fileOf(key)).pipe(response);
      }
      return send(405);
    } catch {
      return send(500);
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const dir = process.env.LOCAL_STORAGE_DIR;
  const secret = process.env.LOCAL_STORAGE_SECRET;
  if (!dir || !secret) throw new Error("LOCAL_STORAGE_DIR and LOCAL_STORAGE_SECRET are required.");
  const port = Number(process.argv[2] ?? process.env.PORT ?? 54332);
  createFakeStorage({ dir, secret }).listen(port, "127.0.0.1", () => console.log(`fake storage on ${port}`));
}
