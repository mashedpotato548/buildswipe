/**
 * The gate: a tiny reverse proxy that runs inside each sandbox, in front of
 * the customer's application (PROMPT_MVP §6.6: "hard to guess and protected,
 * members only, signed token"). BuildSwipe signs a one-minute entry token for
 * a member; the gate checks it, sets a cookie for this preview only, and from
 * then on forwards the browser's requests to the application.
 *
 * Plain Node.js with no dependency, so it runs in any sandbox that has Node.
 * It is kept as text because it is written into the sandbox, not run by us.
 * The signing key is specific to one preview: it opens nothing else.
 */
export const GATE_COOKIE = "__bs_preview";
export const GATE_ENTER_PATH = "/__buildswipe/enter";
export const GATE_HEALTH_PATH = "/__buildswipe/health";

export const GATE_SOURCE = String.raw`
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";

const KEY = Buffer.from(readFileSync(process.env.BS_GATE_KEY_FILE, "utf8").trim(), "hex");
const GATE_PORT = Number(process.env.BS_GATE_PORT);
const APP_PORT = Number(process.env.BS_APP_PORT);
const SECURE = process.env.BS_GATE_INSECURE === "1" ? "" : " Secure;";
const COOKIE = "__bs_preview";
const SESSION_SECONDS = 12 * 3600;
if (KEY.length < 32 || !GATE_PORT || !APP_PORT) throw new Error("gate: bad configuration");

const sign = (text) => createHmac("sha256", KEY).update(text).digest("base64url");
const same = (a, b) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
const now = () => Math.floor(Date.now() / 1000);

// An entry token works once.
const used = new Map();
function validEntry(token) {
  const [exp, nonce, signature, ...rest] = String(token ?? "").split(".");
  if (!exp || !nonce || !signature || rest.length > 0 || !/^\d{1,12}$/.test(exp)) return false;
  if (Number(exp) < now() || Number(exp) > now() + 600) return false;
  if (!same(signature, sign("enter." + exp + "." + nonce))) return false;
  for (const [seen, until] of used) if (until < now()) used.delete(seen);
  if (used.has(nonce)) return false;
  used.set(nonce, Number(exp));
  return true;
}
function validSession(value) {
  const [exp, signature, ...rest] = String(value ?? "").split(".");
  if (!exp || !signature || rest.length > 0 || !/^\d{1,12}$/.test(exp)) return false;
  return Number(exp) >= now() && same(signature, sign("session." + exp));
}
function readCookies(header) {
  const jar = new Map();
  for (const part of String(header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0) jar.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return jar;
}
/** The request as the application should see it: without our cookie. */
function forwardHeaders(headers) {
  const out = { ...headers };
  const kept = String(headers.cookie ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith(COOKIE + "="));
  if (kept.length > 0) out.cookie = kept.join("; ");
  else delete out.cookie;
  return out;
}
const PRIVATE = { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store", "referrer-policy": "no-referrer" };
function refuse(response) {
  response.writeHead(401, { ...PRIVATE, "content-type": "text/html; charset=utf-8" });
  response.end("<!doctype html><meta name=robots content=noindex><title>Private preview</title><p>This preview is private. Open it from BuildSwipe.</p>");
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://gate");
  if (url.pathname === "/__buildswipe/health") {
    response.writeHead(200, { ...PRIVATE, "content-type": "text/plain" });
    response.end("ok");
    return;
  }
  if (url.pathname === "/__buildswipe/enter") {
    if (!validEntry(url.searchParams.get("t"))) return refuse(response);
    const to = url.searchParams.get("to") ?? "/";
    const exp = now() + SESSION_SECONDS;
    response.writeHead(302, {
      ...PRIVATE,
      "set-cookie": COOKIE + "=" + exp + "." + sign("session." + exp) + "; Path=/; HttpOnly;" + SECURE + " SameSite=Lax; Max-Age=" + SESSION_SECONDS,
      // Only ever back into this preview.
      location: /^\/(?!\/)[\x21-\x7e]*$/.test(to) ? to : "/",
    });
    response.end();
    return;
  }
  if (!validSession(readCookies(request.headers.cookie).get(COOKIE))) return refuse(response);

  const upstream = http.request(
    { host: "127.0.0.1", port: APP_PORT, method: request.method, path: request.url, headers: forwardHeaders(request.headers) },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, { ...answer.headers, "x-robots-tag": "noindex, nofollow" });
      answer.pipe(response);
    },
  );
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502, { ...PRIVATE, "content-type": "text/plain" });
    response.end("The application is not answering.");
  });
  request.pipe(upstream);
});

// WebSockets (live reload, real-time features) pass through the same check.
server.on("upgrade", (request, socket, head) => {
  if (!validSession(readCookies(request.headers.cookie).get(COOKIE))) return socket.destroy();
  const upstream = net.connect(APP_PORT, "127.0.0.1", () => {
    const headers = forwardHeaders(request.headers);
    const lines = Object.entries(headers).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map((one) => name + ": " + one));
    upstream.write(request.method + " " + request.url + " HTTP/1.1\r\n" + lines.join("\r\n") + "\r\n\r\n");
    if (head.length > 0) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.listen(GATE_PORT, "0.0.0.0");
`;
