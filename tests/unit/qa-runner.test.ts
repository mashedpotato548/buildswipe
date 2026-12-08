import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { QA_REASONS, qaReportSchema, settleReport } from "@/features/qa/run";
import { createLocalStorage } from "@/server/storage/local";
import { createFakeStorage } from "../support/fake-storage.mjs";

/**
 * The two scripts of the QA job, run for real: the browser driver is spoken
 * to through the official Model Context Protocol client, exactly as Claude
 * Code would, against a small application behind a gate like the preview's;
 * then the sending script converts, uploads and reports. What this cannot
 * prove is the agent itself and the GitHub runner.
 */
const DRIVER = path.resolve("src/features/qa/runner/driver.mjs");
const FINISH = path.resolve("src/features/qa/runner/finish.mjs");
const CRITERIA = ["The total can be shown", "The orders can be exported as a file", "Never reached"];
const RUN_TOKEN = "run-token-of-this-job";
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

const PAGE = `<!doctype html><html><head><title>Orders</title></head><body>
<h1>Orders</h1>
<label>Search <input id="q"></label>
<button id="show">Show total</button>
<p id="total" hidden>Total: 42</p>
<a href="/orders.csv" download="orders.csv">Export CSV</a>
<a href="https://elsewhere.example/">Partner site</a>
<script>document.getElementById('show').onclick=()=>{document.getElementById('total').hidden=false}</script>
</body></html>`;

const listen = (server: http.Server) => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));

describe("the QA job's scripts", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bs-qa-runner-"));
  const out = path.join(dir, "out");
  const store = path.join(dir, "store");
  const secret = "runner-test-storage-secret";
  let entered = 0;
  const app = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://app.test");
    if (url.pathname === "/__enter") {
      entered += 1;
      // Like the preview's gate: the link works once.
      if (entered > 1 || url.searchParams.get("t") !== "one-time") return response.writeHead(403).end("refused");
      return response.writeHead(302, { "set-cookie": "gate=1; Path=/; HttpOnly", location: "/" }).end();
    }
    if (!(request.headers.cookie ?? "").includes("gate=1")) return response.writeHead(403).end("refused");
    if (url.pathname === "/orders.csv") return response.writeHead(200, { "content-type": "text/csv", "content-disposition": "attachment; filename=orders.csv" }).end("id,total\n1,10\n2,32\n");
    return response.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  });
  const storageServer = createFakeStorage({ dir: store, secret });
  const calls: { path: string; authorization: string | undefined; body: unknown }[] = [];
  let storage: ReturnType<typeof createLocalStorage>;
  // BuildSwipe, reduced to the two routes the sending script calls.
  const buildswipe = http.createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw || "null") as { index: number; kind: "video" | "poster" };
    calls.push({ path: request.url ?? "", authorization: request.headers.authorization, body });
    const json = (status: number, value: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
    if (request.headers.authorization !== `Bearer ${RUN_TOKEN}`) return json(401, { error: "unauthorized" });
    if (request.url === "/api/runs/qa/upload") {
      const upload = await storage.signUpload({
        key: `qa/org/request/run/${body.index}.${body.kind === "video" ? "mp4" : "jpg"}`,
        contentType: body.kind === "video" ? "video/mp4" : "image/jpeg",
        maxBytes: 40 * 1024 * 1024,
        expiresAt: new Date(Date.now() + 600_000),
        retentionDays: 30,
      });
      return json(200, { upload });
    }
    if (request.url === "/api/runs/qa/result") return json(200, { accepted: true });
    return json(404, { error: "notFound" });
  });
  let appUrl = "";
  let buildswipeUrl = "";

  beforeAll(async () => {
    appUrl = `http://127.0.0.1:${await listen(app)}`;
    storage = createLocalStorage({ dir: store, url: `http://127.0.0.1:${await listen(storageServer)}`, secret });
    buildswipeUrl = `http://127.0.0.1:${await listen(buildswipe)}`;
    writeFileSync(path.join(dir, "context.json"), JSON.stringify({ title: "Export orders", goal: "Sales can export orders.", notes: "Sign in as demo@example.com.", criteria: CRITERIA, minutes: 21 }));
    writeFileSync(path.join(dir, "entry.json"), JSON.stringify({ url: `${appUrl}/__enter?t=one-time` }));
  });
  afterAll(() => {
    for (const server of [app, storageServer, buildswipe]) server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const env = (deadline: number, to = out) => ({ PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? "", QA_DIR: to, QA_CONTEXT: path.join(dir, "context.json"), QA_ENTRY: path.join(dir, "entry.json"), QA_DEADLINE: String(deadline) });
  async function connect(deadline: number, to = out) {
    const transport = new StdioClientTransport({ command: process.execPath, args: [DRIVER], env: env(deadline, to), stderr: "inherit" });
    const client = new Client({ name: "qa-runner-test", version: "1.0.0" });
    await client.connect(transport);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { type: string; text?: string; mimeType?: string; data?: string }[] };
      return { error: result.isError === true, text: result.content.map((part) => part.text ?? "").join("\n"), content: result.content };
    };
    const closed = async () => {
      const pid = transport.pid;
      await client.close();
      // The driver finishes its report once its input closes.
      for (let attempt = 0; attempt < 100 && pid; attempt += 1) {
        try {
          process.kill(pid, 0);
        } catch {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    return { client, call, closed };
  }
  const report = (to = out) => JSON.parse(readFileSync(path.join(to, "report.json"), "utf8")) as { criteria: { index: number; result: string | null; reason: string | null; attempts: number; steps: { atMs: number; label: string }[]; windows: number[][]; video: string | null }[] };

  it("gives the agent a browser on the application and nothing else, and films each criterion", async () => {
    const { client, call, closed } = await connect(Date.now() + 120_000);
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(tools).toEqual(["list_criteria", "open_criterion", "look", "screenshot", "go_to", "click", "fill", "select_option", "set_checked", "press_key", "wait_for", "read_download", "finish_criterion"]);

    const listed = await call("list_criteria");
    expect(listed.text).toContain("#0 [not tested] The total can be shown");
    expect(listed.text).toContain("Notes for testers: Sign in as demo@example.com.");
    // Nothing can be done outside a recording.
    expect(await call("click", { target: { role: "button", name: "Show total" }, step: "Click" })).toMatchObject({ error: true, text: expect.stringContaining("open_criterion") });

    // Criterion 0: through the gate, on the home page.
    const opened = await call("open_criterion", { index: 0 });
    expect(opened.error).toBe(false);
    expect(opened.text).toContain("Page: /");
    expect(opened.text).toContain('button "Show total"');
    expect(opened.text).not.toContain("Total: 42");
    expect((await call("click", { target: { role: "button", name: "Show total" }, step: "Click Show total" })).text).toContain("Total: 42");
    expect(await call("click", { target: { role: "button", name: "Delete everything" }, step: "Click" })).toMatchObject({ error: true, text: expect.stringContaining("No element matches") });
    expect(await call("click", { target: { role: "button", name: "Show total" }, step: "  " })).toMatchObject({ error: true });
    const picture = await call("screenshot");
    expect(picture.content[0]).toMatchObject({ type: "image", mimeType: "image/jpeg" });
    // The application is the only place the browser goes.
    expect(await call("go_to", { path: "//elsewhere.example/", step: "Leave" })).toMatchObject({ error: true });
    expect(await call("go_to", { path: "https://elsewhere.example/", step: "Leave" })).toMatchObject({ error: true });
    const outside = await call("click", { target: { role: "link", name: "Partner site" }, step: "Click the partner link" });
    expect(outside.text).toContain("Only the application under test can be visited");
    const after = (await call("look")).text;
    expect(after).toContain("Page: /\n");
    expect(after).toContain('button "Show total"');
    expect((await call("finish_criterion", { result: "passed" })).text).toContain("Criterion #0 recorded as passed. Still to test: #1, #2.");
    expect(await call("open_criterion", { index: 0, retry_reason: "again" })).toMatchObject({ error: true, text: expect.stringContaining("already passed") });

    // Criterion 1: a fresh browser, a typed field, a downloaded file, a verdict with a reason.
    const second = await call("open_criterion", { index: 1 });
    expect(second.text).not.toContain("Total: 42");
    expect((await call("fill", { target: { label: "Search" }, text: "invoice", step: "Type invoice in Search" })).error).toBe(false);
    expect((await call("click", { target: { role: "link", name: "Export CSV" }, step: "Click Export CSV" })).text).toContain("A file was downloaded: orders.csv");
    const file = await call("read_download");
    expect(file.text).toContain("Lines with content: 3");
    expect(file.text).toContain("id,total");
    expect(await call("finish_criterion", { result: "failed" })).toMatchObject({ error: true, text: expect.stringContaining("reason") });
    expect(await call("finish_criterion", { result: "merged", reason: "x" })).toMatchObject({ error: true });
    expect((await call("finish_criterion", { result: "failed", reason: "The file has two orders,\nnot three." })).error).toBe(false);
    // One retry, and only with a reason; never a third attempt.
    expect(await call("open_criterion", { index: 1 })).toMatchObject({ error: true, text: expect.stringContaining("retry_reason") });
    expect((await call("open_criterion", { index: 1, retry_reason: "The page did not finish loading." })).error).toBe(false);
    expect((await call("finish_criterion", { result: "failed", reason: "The file has two orders, not three." })).error).toBe(false);
    expect(await call("open_criterion", { index: 1, retry_reason: "Once more." })).toMatchObject({ error: true, text: expect.stringContaining("already retried") });
    expect(await call("open_criterion", { index: 9 })).toMatchObject({ error: true });

    // The agent stops there: criterion 2 was never opened.
    await closed();
    const written = report();
    expect(written.criteria.map((item) => [item.result, item.attempts])).toEqual([
      ["passed", 1],
      ["failed", 2],
      ["blocked", 0],
    ]);
    expect(written.criteria[1]!.reason).toBe("The file has two orders, not three.");
    expect(written.criteria[2]!.reason).toBe("The tester stopped before testing this criterion.");
    expect(written.criteria[0]!.steps.map((step) => step.label)).toEqual(["Open the application", "Click Show total", "Click the partner link"]);
    expect(written.criteria[0]!.video).toBe("criterion-0.webm");
    expect(existsSync(path.join(out, "criterion-0.webm"))).toBe(true);
    expect(existsSync(path.join(out, "criterion-1.webm"))).toBe(true);
    // The gate's one-time link was used once for the whole run.
    expect(entered).toBe(1);
  }, 120_000);

  it.skipIf(!hasFfmpeg)("turns the recordings into short MP4 files, sends them through one-time links, reports, and leaves nothing behind", async () => {
    const done = await new Promise<{ code: number | null; err: string }>((resolve) => {
      const child = spawn(process.execPath, [FINISH], { env: { PATH: process.env.PATH ?? "", QA_DIR: out, QA_CONTEXT: path.join(dir, "context.json"), BUILDSWIPE_URL: buildswipeUrl, RUN_TOKEN } as unknown as NodeJS.ProcessEnv });
      let err = "";
      child.stderr.on("data", (chunk) => (err += String(chunk)));
      child.on("close", (code) => resolve({ code, err }));
    });
    expect(done).toEqual({ code: 0, err: "" });
    expect(calls.map((call) => call.path)).toEqual(["/api/runs/qa/upload", "/api/runs/qa/upload", "/api/runs/qa/upload", "/api/runs/qa/upload", "/api/runs/qa/result"]);
    expect(calls.every((call) => call.authorization === `Bearer ${RUN_TOKEN}`)).toBe(true);

    // What reached the storage plays everywhere: H.264, 4:2:0, even sizes, ready to start before the end is loaded.
    for (const index of [0, 1]) {
      const video = path.join(store, "qa/org/request/run", `${index}.mp4`);
      const probe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,pix_fmt,width,height", "-of", "csv=p=0", video], { encoding: "utf8" });
      expect(probe.stdout.trim()).toBe("h264,1024,640,yuv420p");
      expect(readFileSync(video).subarray(0, 4096).includes(Buffer.from("moov"))).toBe(true);
      expect(readFileSync(path.join(store, "qa/org/request/run", `${index}.jpg`)).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    }
    expect(existsSync(path.join(store, "qa/org/request/run", "2.mp4"))).toBe(false);

    // The report is the one our server accepts, and its times fit inside the shortened recordings.
    const sent = qaReportSchema.parse(calls.at(-1)!.body);
    expect(sent.criteria.map((item) => [item.index, item.result, item.attempts, item.video, item.poster])).toEqual([
      [0, "passed", 1, true, true],
      [1, "failed", 2, true, true],
      [2, "blocked", 1, false, false],
    ]);
    for (const item of sent.criteria.slice(0, 2)) {
      expect(item.durationSec).toBeGreaterThan(1);
      expect(item.durationSec).toBeLessThan(30);
      expect(item.steps.length).toBeGreaterThan(0);
      expect(item.steps.every((step) => step.atSec >= 0 && step.atSec <= item.durationSec)).toBe(true);
    }
    expect(sent.criteria[1]!.steps.map((step) => step.label)).toEqual(["Open the application"]);
    const outcomes = settleReport(CRITERIA, sent, () => true);
    expect(outcomes.map((item) => item.result)).toEqual(["passed", "failed", "blocked"]);
    expect(outcomes[2]!.reason).toBe("The tester stopped before testing this criterion.");
    // Recordings show a customer's application: nothing stays on the runner.
    expect(existsSync(out)).toBe(false);
  }, 120_000);

  it("reports every criterion as blocked when the time is up", async () => {
    const late = path.join(dir, "late");
    entered = 0;
    const { call, closed } = await connect(Date.now() + 1_500, late);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await call("open_criterion", { index: 0 })).toMatchObject({ error: true, text: expect.stringContaining("Time is up") });
    await closed();
    expect(report(late).criteria.map((item) => [item.result, item.reason])).toEqual(CRITERIA.map(() => ["blocked", "Time ran out before this criterion was tested."]));
    expect(QA_REASONS.notRun).toBeTruthy();
  }, 60_000);
});
