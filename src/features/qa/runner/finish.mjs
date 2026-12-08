// BuildSwipe QA: after the test agent has stopped.
//
// Completes the report (a criterion without a verdict is "blocked"), turns
// each raw recording into a short MP4 that plays on every phone (the moments
// where nothing happens are cut), sends the files to BuildSwipe's storage
// through one-time upload links, sends the report, then deletes everything
// from this machine. Needs Node.js 20+, ffmpeg and ffprobe.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";

const DIR = process.env.QA_DIR ?? "";
const CONTEXT_FILE = process.env.QA_CONTEXT ?? "";
const APP_URL = process.env.BUILDSWIPE_URL ?? "";
const RUN_TOKEN = process.env.RUN_TOKEN ?? "";
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FFPROBE = process.env.FFPROBE ?? "ffprobe";
if (!DIR || !CONTEXT_FILE || !APP_URL || !RUN_TOKEN) {
  console.error("qa-finish: QA_DIR, QA_CONTEXT, BUILDSWIPE_URL and RUN_TOKEN are required");
  process.exit(2);
}

const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
const MAX_CLIP_SECONDS = 180;
const round = (value) => Math.round(value * 10) / 10;

const task = JSON.parse(readFileSync(CONTEXT_FILE, "utf8"));
const count = Math.min(8, Array.isArray(task.criteria) ? task.criteria.length : 0);
let recorded = [];
try {
  recorded = JSON.parse(readFileSync(path.join(DIR, "report.json"), "utf8")).criteria ?? [];
} catch {
  recorded = [];
}

function run(command, args) {
  const done = spawnSync(command, args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  return { ok: done.status === 0, out: String(done.stdout ?? "") };
}

function seconds(file) {
  const probe = run(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const value = Number(probe.out.trim());
  return probe.ok && Number.isFinite(value) ? value : 0;
}

/** The moments worth watching, in seconds of the raw recording: sorted, merged, inside the recording, capped in total. */
function keepWindows(windows, total) {
  const sorted = (Array.isArray(windows) ? windows : [])
    .map((pair) => [Math.max(0, Number(pair?.[0]) / 1000), Math.min(total, Number(pair?.[1]) / 1000)])
    .filter(([from, to]) => Number.isFinite(from) && Number.isFinite(to) && to - from > 0.05)
    .sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [from, to] of sorted) {
    const last = merged[merged.length - 1];
    if (last && from - last[1] < 0.6) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  if (merged.length === 0) merged.push([0, Math.min(total, 20)]);
  const kept = [];
  let budget = MAX_CLIP_SECONDS;
  for (const [from, to] of merged) {
    if (budget <= 0) break;
    const end = Math.min(to, from + budget);
    kept.push([from, end]);
    budget -= end - from;
  }
  return kept;
}

/** Where a moment of the raw recording lands once the quiet parts are cut. */
function mapTime(kept, at) {
  let before = 0;
  for (const [from, to] of kept) {
    if (at < from) return before;
    if (at <= to) return before + (at - from);
    before += to - from;
  }
  return before;
}

function convert(index, item) {
  const raw = path.join(DIR, "criterion-" + index + ".webm");
  if (!existsSync(raw) || statSync(raw).size === 0) return null;
  const total = seconds(raw);
  if (total <= 0) return null;
  const kept = keepWindows(item.windows, total);
  const video = path.join(DIR, "criterion-" + index + ".mp4");
  const poster = path.join(DIR, "criterion-" + index + ".jpg");
  const select = kept.map(([from, to]) => "between(t," + from.toFixed(3) + "," + to.toFixed(3) + ")").join("+");
  const filter = "select='" + select + "',setpts=N/FRAME_RATE/TB,scale=trunc(iw/2)*2:trunc(ih/2)*2";
  const encoded = run(FFMPEG, ["-y", "-v", "error", "-i", raw, "-vf", filter, "-r", "25", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", video]);
  if (!encoded.ok || !existsSync(video) || statSync(video).size === 0 || statSync(video).size > MAX_VIDEO_BYTES) return null;
  const length = seconds(video);
  // The picture people see before pressing play: the end of the test, where the result shows.
  const still = run(FFMPEG, ["-y", "-v", "error", "-ss", Math.max(0, length - 0.4).toFixed(2), "-i", video, "-frames:v", "1", "-q:v", "5", poster]);
  const steps = (Array.isArray(item.steps) ? item.steps : []).slice(0, 40).map((step) => ({ atSec: round(Math.min(length, mapTime(kept, Number(step.atMs) / 1000))), label: String(step.label ?? "") }));
  return { video, poster: still.ok && existsSync(poster) ? poster : null, durationSec: round(length), steps };
}

async function call(pathname, body) {
  const response = await fetch(APP_URL + pathname, {
    method: "POST",
    headers: { authorization: "Bearer " + RUN_TOKEN, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error("BuildSwipe answered " + response.status);
  return response.json();
}

async function upload(index, kind, file) {
  try {
    const { upload: ticket } = await call("/api/runs/qa/upload", { index, kind });
    const sent = await fetch(ticket.url, { method: ticket.method, headers: ticket.headers, body: readFileSync(file), signal: AbortSignal.timeout(300000) });
    return sent.ok;
  } catch {
    return false;
  }
}

const criteria = [];
for (let index = 0; index < count; index += 1) {
  const item = recorded.find((candidate) => candidate?.index === index) ?? {};
  const known = item.result === "passed" || item.result === "failed" || item.result === "blocked";
  const clip = convert(index, item);
  const video = clip ? await upload(index, "video", clip.video) : false;
  const poster = video && clip?.poster ? await upload(index, "poster", clip.poster) : false;
  criteria.push({
    index,
    result: known ? item.result : "blocked",
    reason: known ? (item.reason ?? null) : "The tester stopped before testing this criterion.",
    attempts: item.attempts === 2 ? 2 : 1,
    steps: video ? clip.steps : [],
    durationSec: video ? clip.durationSec : 0,
    video,
    poster,
  });
}

let sent = false;
try {
  await call("/api/runs/qa/result", { criteria });
  sent = true;
} catch (error) {
  console.error("qa-finish: the report could not be sent (" + (error?.message ?? "unknown") + ")");
}
// Recordings show a customer's application: nothing stays on the runner.
rmSync(DIR, { recursive: true, force: true });
process.exit(sent ? 0 : 1);
