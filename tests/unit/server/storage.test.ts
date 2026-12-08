import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { storageConfig } from "@/server/env";
import { createLocalStorage } from "@/server/storage/local";
import { assertKey, StorageError } from "@/server/storage/types";
import { BLOB_API_VERSION, createVercelBlobStorage } from "@/server/storage/vercel-blob";
import { createFakeStorage } from "../../support/fake-storage.mjs";

const listen = (server: http.Server) => new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
const soon = (seconds = 60) => new Date(Date.now() + seconds * 1000);

describe("file keys", () => {
  it("accepts what our code builds from ids and nothing that could wander", () => {
    expect(() => assertKey("qa/11111111-1111-4111-8111-111111111111/2.mp4")).not.toThrow();
    for (const bad of ["", "/qa/x.mp4", "qa/../secrets", "qa//x.mp4", "QA/x.mp4", "qa/x y.mp4", "qa/x.mp4?sig=1", "https://elsewhere.test/x", `qa/${"x".repeat(300)}`]) {
      expect(() => assertKey(bad), bad).toThrow(StorageError);
    }
  });
});

describe("the stand-in storage (tests only)", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bs-storage-"));
  const secret = "unit-test-storage-secret";
  const server = createFakeStorage({ dir, secret });
  let storage: ReturnType<typeof createLocalStorage>;
  const video = Buffer.from("0123456789".repeat(100));

  beforeAll(async () => {
    storage = createLocalStorage({ dir, url: `http://127.0.0.1:${await listen(server)}`, secret });
  });
  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const ticket = (key: string, over: Partial<Parameters<typeof storage.signUpload>[0]> = {}) =>
    storage.signUpload({ key, contentType: "video/mp4", maxBytes: 5_000, expiresAt: soon(), retentionDays: 30, ...over });
  const put = (upload: Awaited<ReturnType<typeof ticket>>, body: Buffer, headers = upload.headers) => fetch(upload.url, { method: upload.method, headers, body: new Uint8Array(body) });

  it("takes one file through its upload link, then serves it through a short-lived link, in pieces", async () => {
    const key = "qa/org-a/request-1/run-1/0.mp4";
    expect(await storage.head(key)).toBeNull();
    expect((await put(await ticket(key), video)).status).toBe(200);
    expect(await storage.head(key)).toEqual({ size: video.length });

    const link = (await storage.signReads([key], soon())).get(key)!;
    const whole = await fetch(link);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await whole.arrayBuffer()).equals(video)).toBe(true);
    // A phone asks for a video in pieces.
    const part = await fetch(link, { headers: { range: "bytes=10-19" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 10-19/${video.length}`);
    expect(await part.text()).toBe("0123456789");
    expect((await fetch(link, { headers: { range: `bytes=${video.length + 5}-` } })).status).toBe(416);
  });

  it("refuses an upload of another type, a larger one, an expired or altered link", async () => {
    const key = "qa/org-a/request-1/run-1/1.mp4";
    const upload = await ticket(key, { maxBytes: 500 });
    expect((await put(upload, video.subarray(0, 100), { "content-type": "text/html" })).status).toBe(400);
    expect((await put(upload, video)).status).toBe(413);
    // The limits travel in the link, under its signature: changing one breaks it.
    expect((await put({ ...upload, url: upload.url.replace("max=500", "max=5000000") }, video)).status).toBe(403);
    expect((await put({ ...upload, url: upload.url.replace("/1.mp4", "/7.mp4") }, video.subarray(0, 100))).status).toBe(403);
    expect((await put(await ticket(key, { expiresAt: new Date(Date.now() - 1_000) }), video.subarray(0, 100))).status).toBe(403);
    expect(await storage.head(key)).toBeNull();
    expect(await storage.head("qa/org-a/request-1/run-1/7.mp4")).toBeNull();
  });

  it("gives a reading link that opens one file only, for a while only, and cannot write", async () => {
    const mine = "qa/org-a/request-1/run-2/0.mp4";
    const theirs = "qa/org-b/request-9/run-9/0.mp4";
    for (const key of [mine, theirs]) expect((await put(await ticket(key), video)).status).toBe(200);
    const link = (await storage.signReads([mine], soon())).get(mine)!;
    expect((await fetch(link.replace("org-a/request-1/run-2", "org-b/request-9/run-9"))).status).toBe(403);
    expect((await fetch(link.split("?")[0]!)).status).toBe(403);
    expect((await fetch(link, { method: "PUT", headers: { "content-type": "video/mp4" }, body: video })).status).toBe(403);
    expect((await fetch((await storage.signReads([mine], new Date(Date.now() - 1_000))).get(mine)!)).status).toBe(403);

    await storage.remove([mine]);
    expect(await storage.head(mine)).toBeNull();
    expect((await fetch(link)).status).toBe(404);
    expect(await storage.head(theirs)).toEqual({ size: video.length });
  });
});

/**
 * Our use of Vercel Blob, through the installed SDK, against a stand-in for
 * the Blob API (the SDK reads its address from VERCEL_BLOB_API_URL). What
 * this cannot prove is that Vercel accepts the links: see docs/JOURNAL.md.
 */
describe("Vercel Blob (private store)", () => {
  type Seen = { method: string; url: string; authorization: string | undefined; version: string | undefined; body: Record<string, unknown> | null };
  const seen: Seen[] = [];
  const TOKEN = "vercel_blob_rw_teststoreid_0123456789abcdef";
  const api = http.createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    seen.push({ method: request.method ?? "", url: request.url ?? "", authorization: request.headers.authorization, version: request.headers["x-api-version"] as string | undefined, body });
    const json = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };
    const url = new URL(request.url ?? "/", "http://blob.test");
    if (request.method === "POST" && url.pathname === "/signed-token") {
      const payload = Buffer.from(JSON.stringify({ storeId: "store_teststoreid", ...body })).toString("base64url");
      return json(200, { delegationToken: `${payload}.signature`, clientSigningToken: "client-signing-token" });
    }
    if (request.method === "GET" && url.searchParams.get("url") === "qa/a/b/c/0.mp4") {
      return json(200, { url: "https://teststoreid.private.blob.test/qa/a/b/c/0.mp4", downloadUrl: "x", pathname: "qa/a/b/c/0.mp4", size: 1234, contentType: "video/mp4", contentDisposition: "inline", cacheControl: "private", uploadedAt: new Date().toISOString(), etag: "e" });
    }
    if (request.method === "GET") return json(404, { error: { code: "not_found", message: "The requested blob does not exist" } });
    if (request.method === "POST" && url.pathname === "/delete") return json(200, {});
    return json(500, { error: { code: "unknown_error", message: "unexpected" } });
  });
  let storage: ReturnType<typeof createVercelBlobStorage>;

  beforeAll(async () => {
    vi.stubEnv("VERCEL_BLOB_API_URL", `http://127.0.0.1:${await listen(api)}`);
    storage = createVercelBlobStorage({ token: TOKEN });
  });
  afterEach(() => {
    seen.length = 0;
  });
  afterAll(() => {
    api.close();
    vi.unstubAllEnvs();
  });

  it("speaks the version of the Blob API the installed SDK speaks", () => {
    const chunk = readFileSync("node_modules/@vercel/blob/dist/index.js", "utf8");
    const file = /from "\.\/(chunk-[A-Z0-9]+\.js)"/.exec(chunk)![1]!;
    const version = /var BLOB_API_VERSION = (\d+);/.exec(readFileSync(`node_modules/@vercel/blob/dist/${file}`, "utf8"))![1];
    expect(BLOB_API_VERSION).toBe(version);
  });

  it("asks for an upload link limited to one path, one type, a size and a few minutes, kept thirty days", async () => {
    const expiresAt = soon(600);
    const upload = await storage.signUpload({ key: "qa/a/b/c/0.mp4", contentType: "video/mp4", maxBytes: 40_000_000, expiresAt, retentionDays: 30 });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ method: "POST", url: "/signed-token", authorization: `Bearer ${TOKEN}`, version: BLOB_API_VERSION });
    expect(seen[0]!.body).toEqual({ pathname: "qa/a/b/c/0.mp4", operations: ["put"], validUntil: expiresAt.getTime(), maximumSizeInBytes: 40_000_000, allowedContentTypes: ["video/mp4"] });

    const url = new URL(upload.url);
    expect(url.searchParams.get("pathname")).toBe("qa/a/b/c/0.mp4");
    const query = [...url.searchParams.entries()].map(([name, value]) => `${name}=${value}`).join("&");
    expect(query).toContain("video/mp4");
    expect(query).toContain("40000000");
    expect(query).toMatch(/=30(&|$)/);
    expect(upload.method).toBe("PUT");
    expect(upload.headers).toEqual({ "x-api-version": BLOB_API_VERSION, "x-vercel-blob-store-id": "teststoreid", "x-vercel-blob-access": "private", "x-content-type": "video/mp4" });
    // The link and its headers carry no credential of ours.
    expect(JSON.stringify(upload)).not.toContain(TOKEN);
  });

  it("signs one reading link per file, each for its own file", async () => {
    const links = await storage.signReads(["qa/a/b/c/0.mp4", "qa/a/b/c/0.jpg"], soon(900));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.body).toMatchObject({ pathname: "*", operations: ["get"] });
    expect([...links.keys()]).toEqual(["qa/a/b/c/0.mp4", "qa/a/b/c/0.jpg"]);
    const video = new URL(links.get("qa/a/b/c/0.mp4")!);
    const poster = new URL(links.get("qa/a/b/c/0.jpg")!);
    expect(video.hostname).toContain("teststoreid");
    expect(video.hostname).toContain("private");
    expect(video.pathname).toBe("/qa/a/b/c/0.mp4");
    expect(video.search).not.toBe(poster.search);
    expect(`${video}${poster}`).not.toContain(TOKEN);
    expect((await storage.signReads([], soon())).size).toBe(0);
    expect(seen).toHaveLength(1);
  });

  it("reads a file's size, knows a missing file, deletes, and hides the provider's words", async () => {
    expect(await storage.head("qa/a/b/c/0.mp4")).toEqual({ size: 1234 });
    expect(await storage.head("qa/a/b/c/5.mp4")).toBeNull();
    await storage.remove(["qa/a/b/c/0.mp4"]);
    expect(seen.at(-1)).toMatchObject({ method: "POST", url: "/delete", body: { urls: ["qa/a/b/c/0.mp4"] } });
    await expect(storage.signUpload({ key: "../x", contentType: "video/mp4", maxBytes: 1, expiresAt: soon(), retentionDays: 30 })).rejects.toThrow("Storage: unexpected key");
    const past = storage.signUpload({ key: "qa/a/b/c/1.mp4", contentType: "video/mp4", maxBytes: 1, expiresAt: new Date(Date.now() - 5_000), retentionDays: 30 });
    await expect(past).rejects.toThrow("Storage: could not prepare an upload");
  });
});

describe("where recordings are kept, by configuration", () => {
  afterEach(() => vi.unstubAllEnvs());
  const local = () => {
    vi.stubEnv("STORAGE_PROVIDER", "local");
    vi.stubEnv("LOCAL_STORAGE_DIR", "/tmp/x");
    vi.stubEnv("LOCAL_STORAGE_URL", "http://127.0.0.1:1");
    vi.stubEnv("LOCAL_STORAGE_SECRET", "s".repeat(32));
  };

  it("is nowhere until a store is set up, and never the stand-in on a hosted deployment", () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("STORAGE_PROVIDER", "");
    expect(storageConfig()).toBeNull();
    local();
    expect(storageConfig()).toMatchObject({ provider: "local" });
    vi.stubEnv("VERCEL", "1");
    expect(storageConfig()).toBeNull();
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_store_token");
    expect(storageConfig()).toEqual({ provider: "vercel-blob", token: "vercel_blob_rw_store_token" });
  });
});
