// A stand-in for Anthropic's Messages API, for tests. It answers the two calls
// our application makes (the request-sheet writer and the card summary) from
// the data it was sent, and keeps what it received so tests can check that
// instructions and data travelled separately.
import { createServer } from "node:http";

/** The JSON document our application placed inside <data>. */
export function readData(body) {
  const message = body?.messages?.at(-1);
  const text = typeof message?.content === "string" ? message.content : (message?.content ?? []).map((block) => block.text ?? "").join("");
  const match = /<data>\n([\s\S]*)\n<\/data>/.exec(text);
  return match ? JSON.parse(match[1]) : null;
}

const words = (text, count) => text.replace(/\s+/g, " ").trim().split(" ").slice(0, count).join(" ");

/** What the stand-in "model" writes for a request. Deterministic, so tests can predict it. */
export function sheetFor(data) {
  const request = String(data?.request ?? "");
  const answered = Array.isArray(data?.answers) && data.answers.some((item) => String(item.answer ?? "").trim().length > 0);
  const current = data?.currentSheet ?? null;
  const vague = /\bvague\b/i.test(request) && !answered;
  return {
    title: current?.title ?? `Add ${words(request, 6)}`.slice(0, 80),
    goal: current?.goal ?? `The team wants: ${words(request, 30)}.`,
    criteria: current?.criteria ?? [`On the orders page, a visitor sees: ${words(request, 8)}.`, "The change is visible without reloading the page."],
    outOfScope: current?.outOfScope ?? ["Changes to other pages."],
    questions: vague ? ["Which page should this appear on?"] : [],
  };
}

/** What the stand-in "model" writes on a card from a diff: one line per file, three at most. */
export function summaryFor(data) {
  const files = Array.isArray(data?.files) ? data.files : [];
  return { changes: files.slice(0, 3).map((file) => `${file.status === "added" ? "Adds" : file.status === "removed" ? "Removes" : "Changes"} ${file.path}`) };
}

/** The HTTP answer for one request body: [status, json]. */
export function answerFor(body) {
  const data = readData(body);
  // The other call our application makes: "What changes" on a card, from the diff.
  if (Array.isArray(data?.files)) {
    const base = { id: "msg_fake", type: "message", role: "assistant", model: body?.model ?? "fake", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } };
    if (/SUMMARY-DOWN/.test(String(data.title ?? ""))) return [529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }];
    return [200, { ...base, content: [{ type: "text", text: JSON.stringify(summaryFor(data)) }], stop_reason: "end_turn" }];
  }
  const request = String(data?.request ?? "");
  if (/AI-DOWN/.test(request)) return [529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } }];
  const base = { id: "msg_fake", type: "message", role: "assistant", model: body?.model ?? "fake", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } };
  if (/AI-REFUSE/.test(request)) return [200, { ...base, content: [], stop_reason: "refusal" }];
  if (/AI-GARBAGE/.test(request)) return [200, { ...base, content: [{ type: "text", text: "not json" }], stop_reason: "end_turn" }];
  return [200, { ...base, content: [{ type: "text", text: JSON.stringify(sheetFor(data)) }], stop_reason: "end_turn" }];
}

/** A fetch function that plays the API in-process, for unit tests. `calls` receives every request body. */
export function fakeAnthropicFetch(calls = []) {
  return async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    calls.push({ body, headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()) });
    const [status, json] = answerFor(body);
    return new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json", "request-id": "req_fake" } });
  };
}

export function startFakeAnthropic(port) {
  const calls = [];
  const server = createServer((request, response) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => {
      const send = (status, json) => {
        response.writeHead(status, { "content-type": "application/json", "request-id": "req_fake" });
        response.end(JSON.stringify(json));
      };
      if (request.method === "GET" && request.url === "/health") return send(200, { ok: true });
      if (request.method === "GET" && request.url === "/__calls") return send(200, { calls });
      if (request.method === "POST" && request.url === "/v1/messages") {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        calls.push({ body });
        return send(...answerFor(body));
      }
      send(404, { type: "error", error: { type: "not_found_error", message: "Not found" } });
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, calls })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.FAKE_ANTHROPIC_PORT ?? 54331);
  await startFakeAnthropic(port);
  console.log(`fake Anthropic on ${port}`);
}
