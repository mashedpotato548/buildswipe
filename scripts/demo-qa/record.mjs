#!/usr/bin/env node
/**
 * Records the "QA test recording" demo clips against the static Acme CRM app in ./app.
 *
 *   node scripts/demo-qa/record.mjs                 # record every scenario
 *   node scripts/demo-qa/record.mjs --only=csv-button,login-stuck
 *
 * Outputs (overwritten on every run):
 *   public/demo/qa/<clipId>.mp4 + .jpg
 *   src/features/demo/qa-clips.generated.json
 *
 * Needs `playwright` (already in node_modules) and ffmpeg/ffprobe on PATH.
 * Raw webm files and other temp files go to $DEMO_QA_TMP or <os tmpdir>/demo-qa.
 */
import { spawnSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
// The sample app is served by the product too ("Open preview" on sample cards).
const APP_DIR = path.join(HERE, '..', '..', 'public', 'demo', 'app');
const OUT_DIR = path.join(ROOT, 'public', 'demo', 'qa');
const JSON_PATH = path.join(ROOT, 'src', 'features', 'demo', 'qa-clips.generated.json');
const TMP_DIR = process.env.DEMO_QA_TMP || path.join(os.tmpdir(), 'demo-qa');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';

const WIDTH = 960;
const HEIGHT = 600;
const FPS = 25;
const CRF = 29;
const LEAD_IN_SEC = 0.08; // blank time kept before the page first paints
const CAPTURE_LAG_SEC = 0.05; // measured: the first paint shows up in the video ~2 frames after the browser reports it
const MIN_SEC = 4;
const MAX_SEC = 9;
const MAX_CLIP_KB = 250;
const MAX_TOTAL_KB = 2500;
const MAX_ATTEMPTS = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------------------------------------
// Fake cursor: headless recordings have no pointer, so every page draws one from mouse events.
// ---------------------------------------------------------------------------------------------
function installFakeCursor() {
  if (window.top !== window) return;
  const KEY = '__qa_cursor_pos';
  const dot = document.createElement('div');
  dot.setAttribute('data-qa-cursor', '');
  dot.style.cssText = [
    'position:fixed', 'left:0', 'top:0', 'width:18px', 'height:18px', 'margin:-9px 0 0 -9px', 'border-radius:50%',
    'background:rgba(17,24,39,0.74)', 'border:2px solid rgba(255,255,255,0.95)', 'box-shadow:0 1px 6px rgba(0,0,0,0.4)',
    'pointer-events:none', 'z-index:2147483647', 'display:none', 'box-sizing:border-box', 'will-change:transform',
  ].join(';');
  let x = 0;
  let y = 0;
  let pressed = false;
  const paint = () => {
    dot.style.display = 'block';
    dot.style.transform = `translate(${x}px, ${y}px) scale(${pressed ? 0.78 : 1})`;
  };
  const ripple = () => {
    const ring = document.createElement('div');
    ring.style.cssText = [
      'position:fixed', `left:${x}px`, `top:${y}px`, 'width:44px', 'height:44px', 'margin:-22px 0 0 -22px', 'border-radius:50%',
      'border:2px solid rgba(17,24,39,0.7)', 'background:rgba(17,24,39,0.14)', 'pointer-events:none', 'z-index:2147483646',
      'box-sizing:border-box',
    ].join(';');
    document.documentElement.appendChild(ring);
    ring
      .animate([{ transform: 'scale(0.3)', opacity: 0.9 }, { transform: 'scale(1.15)', opacity: 0 }], { duration: 480, easing: 'ease-out' })
      .finished.then(() => ring.remove(), () => ring.remove());
  };
  const attach = () => {
    document.documentElement.appendChild(dot);
    try {
      const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (saved) { x = saved.x; y = saved.y; paint(); }
    } catch { /* first visit */ }
  };
  if (document.documentElement && document.body) attach();
  else document.addEventListener('DOMContentLoaded', attach);
  window.addEventListener('mousemove', (e) => {
    x = e.clientX; y = e.clientY; paint();
    try { sessionStorage.setItem(KEY, JSON.stringify({ x, y })); } catch { /* ignore */ }
  }, true);
  window.addEventListener('mousedown', (e) => { x = e.clientX; y = e.clientY; pressed = true; paint(); ripple(); }, true);
  window.addEventListener('mouseup', () => { pressed = false; paint(); }, true);
}

// ---------------------------------------------------------------------------------------------
// Human-paced driver
// ---------------------------------------------------------------------------------------------
class Driver {
  constructor(page) {
    this.page = page;
    this.mouse = { x: WIDTH / 2, y: HEIGHT / 2 };
    this.marks = []; // { wall, label }
  }

  /** Log a step at the current moment. */
  step(label) { this.marks.push({ wall: Date.now(), label }); }

  pause(ms) { return sleep(ms); }

  async place(x, y) {
    this.mouse = { x, y };
    await this.page.mouse.move(x, y);
  }

  async point(target, offset = {}) {
    if (typeof target !== 'string') return target;
    const box = await this.page.locator(target).first().boundingBox();
    if (!box) throw new Error(`Element not found or not visible: ${target}`);
    return { x: box.x + box.width * (offset.fx ?? 0.5), y: box.y + box.height * (offset.fy ?? 0.5) };
  }

  /** Move the mouse along a slightly curved, eased path. */
  async moveTo(target, ms, offset) {
    const to = await this.point(target, offset);
    const from = { ...this.mouse };
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const duration = ms ?? Math.min(750, Math.max(320, 220 + dist * 0.9));
    const steps = Math.max(10, Math.round(duration / 16));
    const bend = Math.min(26, dist * 0.08);
    const nx = dist ? -(to.y - from.y) / dist : 0;
    const ny = dist ? (to.x - from.x) / dist : 0;
    const started = Date.now();
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const arc = Math.sin(Math.PI * e) * bend;
      await this.page.mouse.move(from.x + (to.x - from.x) * e + nx * arc, from.y + (to.y - from.y) * e + ny * arc);
      const wait = started + (duration * i) / steps - Date.now();
      if (wait > 0) await sleep(wait);
    }
    this.mouse = to;
  }

  async click(target, { moveMs, offset, settle = 140 } = {}) {
    await this.moveTo(target, moveMs, offset);
    await sleep(settle);
    await this.page.mouse.down();
    await sleep(70);
    await this.page.mouse.up();
  }

  type(text, delay = 60) { return this.page.keyboard.type(text, { delay }); }
}

async function expectText(page, selector, expected) {
  const text = (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim();
  if (!text.includes(expected)) throw new Error(`Expected ${selector} to contain "${expected}" but found "${text}"`);
}

async function clickExportAndCountRows(d, expectedRows) {
  const downloadPromise = d.page.waitForEvent('download', { timeout: 10_000 });
  // Aim at the lower edge of the button so the pointer does not hide its label.
  await d.click('#export-csv', { offset: { fx: 0.55, fy: 0.88 } });
  const download = await downloadPromise;
  if (download.suggestedFilename() !== 'customers.csv') throw new Error(`Unexpected download name ${download.suggestedFilename()}`);
  const csv = await fs.readFile(await download.path(), 'utf8');
  const rows = csv.trim().split('\n').length - 1;
  if (rows !== expectedRows) throw new Error(`customers.csv has ${rows} rows, expected ${expectedRows}`);
  await expectText(d.page, '.toast', `customers.csv downloaded · ${expectedRows} rows`);
}

// ---------------------------------------------------------------------------------------------
// Scenarios. `run` is called once the page has loaded; the first step is logged by the scenario.
// ---------------------------------------------------------------------------------------------
const SCENARIOS = [
  {
    id: 'csv-button',
    page: 'customers.html',
    start: { x: 470, y: 380 },
    async run(d) {
      d.step('Open the Customers page');
      await expectText(d.page, '#count', '128 customers');
      await d.pause(1100);
      d.step('Find the Export CSV button');
      await d.moveTo('#export-csv', 800, { fx: 0.55, fy: 0.88 });
      await d.pause(800);
      d.step('Check the button is visible and enabled');
      if (!(await d.page.locator('#export-csv').isEnabled())) throw new Error('Export CSV is disabled');
      await d.pause(1700);
    },
  },
  {
    id: 'csv-download',
    page: 'customers.html',
    start: { x: 430, y: 360 },
    async run(d) {
      d.step('Open the Customers page');
      await d.pause(1000);
      d.step('Click Export CSV');
      await clickExportAndCountRows(d, 128);
      await d.pause(900);
      d.step('Check the file has 128 rows');
      await d.pause(2000);
    },
  },
  {
    id: 'csv-filtered',
    page: 'customers.html',
    start: { x: 520, y: 400 },
    async run(d) {
      d.step('Open the Customers page');
      await d.pause(800);
      d.step('Type "Casablanca" in the search box');
      await d.click('#search', { offset: { fx: 0.45 } });
      await d.pause(250);
      await d.type('Casablanca');
      await expectText(d.page, '#count', '12 customers');
      await d.pause(800);
      d.step('Click Export CSV');
      await clickExportAndCountRows(d, 12);
      await d.pause(800);
      d.step('Check the file has 12 rows');
      await d.pause(1800);
    },
  },
  {
    id: 'leads-column',
    page: 'leads.html',
    start: { x: 450, y: 390 },
    async run(d) {
      d.step('Open the Leads page');
      await d.pause(1100);
      d.step('Find the Last contacted column');
      await d.moveTo('#th-last', 800, { fx: 0.45, fy: 0.86 });
      await d.pause(800);
      d.step('Check every lead shows a date');
      const dates = await d.page.locator('#rows tr td:last-child').allInnerTexts();
      if (dates.length !== 9 || !dates.every((t) => /^[A-Z][a-z]{2} \d{1,2}, 2026$/.test(t.trim()))) {
        throw new Error(`Unexpected Last contacted values: ${dates.join(' | ')}`);
      }
      await d.moveTo({ x: 928, y: 330 }, 900);
      await d.pause(1100);
    },
  },
  {
    id: 'leads-sort',
    page: 'leads.html',
    start: { x: 480, y: 400 },
    async run(d) {
      d.step('Open the Leads page');
      await d.pause(1100);
      d.step('Click the Last contacted header');
      await d.click('#th-last', { moveMs: 750, offset: { fx: 0.45, fy: 0.86 } });
      await expectText(d.page, '#rows tr:first-child', 'Dec 4, 2026');
      await expectText(d.page, '#th-last', '↓');
      await d.pause(900);
      d.step('Check rows are sorted most recent first');
      await d.moveTo({ x: 928, y: 240 }, 700);
      await d.pause(1500);
    },
  },
  {
    id: 'quote-discount',
    page: 'quote.html',
    start: { x: 420, y: 300 },
    async run(d) {
      d.step('Open the New quote form');
      await expectText(d.page, '#total', '12,400.00 MAD');
      await d.pause(1000);
      d.step('Type 10 in Discount (%)');
      await d.click('#discount', { moveMs: 700 });
      await d.pause(350);
      await d.type('10', 140);
      await expectText(d.page, '#total', '11,160.00 MAD');
      await d.pause(800);
      d.step('Check the total is 11,160.00 MAD');
      await d.moveTo('#total', 600, { fx: 0.1, fy: 1.5 });
      await d.pause(1500);
    },
  },
  {
    id: 'quote-discount-invalid',
    page: 'quote.html',
    start: { x: 420, y: 300 },
    async run(d) {
      d.step('Open the New quote form');
      await d.pause(900);
      d.step('Type 150 in Discount (%)');
      await d.click('#discount', { moveMs: 700 });
      await d.pause(350);
      await d.type('150', 140);
      await expectText(d.page, '#total', '−6,200.00 MAD');
      await d.pause(800);
      d.step('Look for a validation error');
      await d.moveTo('#discount', 450, { fx: 1.5, fy: 0.6 });
      await d.pause(700);
      d.step('Check the total is not negative');
      await d.moveTo('#total', 550, { fx: 0.1, fy: 1.5 });
      await d.pause(1700);
    },
  },
  {
    id: 'orders-filter',
    page: 'orders.html',
    start: { x: 500, y: 380 },
    async run(d) {
      d.step('Open the Orders page');
      await d.pause(700);
      d.step('Filter by status: Shipped');
      await d.click('#dd-status .dd-btn', { moveMs: 550, offset: { fx: 0.74 } });
      await d.pause(350);
      await d.click('#dd-status .dd-opt[data-value="Shipped"]', { moveMs: 320, offset: { fx: 0.62 } });
      await d.pause(550);
      d.step('Filter by city: Rabat');
      await d.click('#dd-city .dd-btn', { moveMs: 420, offset: { fx: 0.74 } });
      await d.pause(350);
      await d.click('#dd-city .dd-opt[data-value="Rabat"]', { moveMs: 320, offset: { fx: 0.62 } });
      await expectText(d.page, '#count', '3 orders');
      await d.pause(850);
      d.step('Reload the page');
      await d.page.reload({ waitUntil: 'load' });
      await d.pause(800);
      d.step('Check both filters are still applied');
      await expectText(d.page, '#dd-status', 'Shipped');
      await expectText(d.page, '#dd-city', 'Rabat');
      await expectText(d.page, '#count', '3 orders');
      await d.moveTo('#dd-status .dd-btn', 550, { fx: 0.8, fy: 1.25 });
      await d.pause(1300);
    },
  },
  {
    id: 'login-stuck',
    page: 'login.html',
    start: { x: 640, y: 430 },
    async run(d) {
      d.step('Open the login page');
      await d.pause(550);
      d.step('Enter the QA account credentials');
      await d.click('#email', { moveMs: 450, offset: { fx: 0.4 }, settle: 100 });
      await d.pause(120);
      await d.type('qa@acme.test', 55);
      await d.pause(200);
      await d.click('#password', { moveMs: 300, offset: { fx: 0.4 }, settle: 100 });
      await d.pause(120);
      await d.type('Acme-QA-26', 50);
      await d.pause(350);
      d.step('Click Sign in');
      await d.click('#sign-in', { moveMs: 420, offset: { fx: 0.72, fy: 0.86 } });
      await d.pause(600);
      d.step('Wait for the dashboard to load');
      await d.pause(3500);
      await expectText(d.page, '#sign-in', 'Signing in');
    },
  },
  {
    id: 'invoice-email-fr',
    page: 'invoice-email.html',
    start: { x: 430, y: 330 },
    async run(d) {
      d.step('Open the invoice email preview');
      await expectText(d.page, '#mail-body', 'Hello Yasmine');
      await d.pause(1200);
      d.step('Switch the language to Français');
      await d.click('#lang button[data-lang="fr"]', { moveMs: 750, offset: { fx: 0.5, fy: 0.9 } });
      await expectText(d.page, '#mail-body', 'Bonjour Yasmine, veuillez trouver ci-joint votre facture n° 2026-0412');
      await d.pause(900);
      d.step('Check the email body is in French');
      await d.moveTo('.attach', 700, { fx: 1.3, fy: 0.5 });
      await d.pause(1700);
    },
  },
];

// ---------------------------------------------------------------------------------------------
// Static file server for ./app
// ---------------------------------------------------------------------------------------------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = path.join(APP_DIR, urlPath === '/' ? 'index.html' : urlPath);
    if (!file.startsWith(APP_DIR + path.sep)) { res.writeHead(403).end(); return; }
    const stream = createReadStream(file);
    stream.on('open', () => {
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      stream.pipe(res);
    });
    stream.on('error', () => { res.writeHead(404).end('Not found'); });
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

// ---------------------------------------------------------------------------------------------
// ffmpeg helpers
// ---------------------------------------------------------------------------------------------
function run(bin, args) {
  const res = spawnSync(bin, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (res.error) throw new Error(`${bin} could not be started: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`${bin} ${args.join(' ')} failed (${res.status}):\n${res.stderr.slice(-2000)}`);
  return res;
}

function probe(file) {
  const res = run(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=codec_name,profile,pix_fmt,width,height,avg_frame_rate:format=duration', '-of', 'json', file]);
  const data = JSON.parse(res.stdout);
  const audio = run(FFPROBE, ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file]);
  return { ...data.streams[0], duration: Number(data.format.duration), audioStreams: audio.stdout.trim() ? 1 : 0 };
}

/**
 * Finds where the blank white lead-in ends in the raw video (see `recordScenario`): the time of the
 * first non-blank frame after the opening run of white frames. The very first frame can be a
 * half-sized junk frame from before the viewport is applied, so the white run may start a few
 * frames in. Returns null if the video does not open with a blank white run.
 */
function detectBlankLeadIn(file) {
  const res = run(FFMPEG, ['-hide_banner', '-v', 'error', '-t', '5', '-i', file,
    '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-an', '-f', 'null', '-']);
  const frames = [...res.stdout.matchAll(/pts_time:([\d.]+)\s+lavfi\.signalstats\.YAVG=([\d.]+)/g)]
    .map((m) => ({ t: Number(m[1]), y: Number(m[2]) }));
  const isBlank = (f) => f.y >= 231; // pure white is 235 in limited-range video
  const start = frames.findIndex((f) => f.t <= 0.3 && isBlank(f));
  if (start === -1) return null;
  const first = frames.slice(start).find((f) => !isBlank(f));
  return first ? first.t : null;
}

function transcode(raw, out, startSec, durationSec) {
  run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y',
    '-ss', startSec.toFixed(3), '-i', raw, '-t', durationSec.toFixed(3),
    '-an', '-sn', '-map_metadata', '-1',
    '-vf', `fps=${FPS},scale=${WIDTH}:${HEIGHT}:flags=lanczos:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p`,
    '-c:v', 'libx264', '-profile:v', 'main', '-level:v', '3.1', '-preset', 'veryslow', '-crf', String(CRF),
    '-pix_fmt', 'yuv420p', '-r', String(FPS), '-g', String(FPS * 10), '-keyint_min', String(FPS * 10),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-movflags', '+faststart', out]);
}

function poster(mp4, out, atSec) {
  run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', atSec.toFixed(3), '-i', mp4,
    '-frames:v', '1', '-q:v', '4', '-pix_fmt', 'yuvj420p', '-update', '1', out]);
}

// ---------------------------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------------------------
async function recordScenario(browser, origin, scenario, attempt = 1) {
  const rawDir = path.join(TMP_DIR, 'raw', scenario.id);
  await fs.rm(rawDir, { recursive: true, force: true });
  await fs.mkdir(rawDir, { recursive: true });

  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'Africa/Casablanca',
    acceptDownloads: true,
    recordVideo: { dir: rawDir, size: { width: WIDTH, height: HEIGHT } },
  });
  await context.addInitScript(installFakeCursor);

  let page;
  let driver;
  let paintWall;
  let endWall;
  try {
    page = await context.newPage();
    page.setDefaultTimeout(10_000);
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('requestfailed', (req) => pageErrors.push(`request failed: ${req.url()}`));
    page.on('request', (req) => { if (!req.url().startsWith(origin) && !req.url().startsWith('blob:')) pageErrors.push(`external request: ${req.url()}`); });

    // Chromium only emits screencast frames when something repaints, so the moment the recording
    // starts is not known precisely. Open with a blank page that repaints an invisible 2px square:
    // that gives the video a white lead-in whose end (the app's first paint) can be found in the
    // video and matched to the wall clock. The lead-in is trimmed off again when transcoding.
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px';
      document.documentElement.appendChild(el);
      el.animate([{ background: '#ffffff' }, { background: '#fdfdfd' }], { duration: 200, iterations: Infinity, direction: 'alternate' });
    });
    await sleep(350);
    await page.goto(`${origin}/${scenario.page}`, { waitUntil: 'load' });
    // Wall-clock time of the first paint; used to line the step log up with the video timeline.
    paintWall = await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const entry = performance.getEntriesByType('paint')[0];
        resolve(entry ? performance.timeOrigin + entry.startTime : Date.now());
      }));
    }));

    driver = new Driver(page);
    await driver.place(scenario.start.x, scenario.start.y);
    await scenario.run(driver);
    endWall = Date.now();
    if (pageErrors.length) throw new Error(`Page errors in ${scenario.id}: ${pageErrors.join('; ')}`);
  } finally {
    await context.close(); // flushes the video file
  }
  const raw = await page.video().path();

  // Map wall-clock times onto the raw video timeline, using the end of the blank lead-in (= the
  // app's first paint) as the sync point.
  const leadIn = detectBlankLeadIn(raw);
  if (leadIn == null) {
    if (attempt < MAX_ATTEMPTS) {
      process.stdout.write(`(no blank lead-in found, retrying) `);
      return recordScenario(browser, origin, scenario, attempt + 1);
    }
    throw new Error(`${scenario.id}: could not find the blank lead-in in ${raw}, so the step offsets cannot be synced`);
  }
  const toVideoSec = (wall) => leadIn + (wall - paintWall) / 1000 - CAPTURE_LAG_SEC;
  const cutSec = Math.max(0, leadIn - LEAD_IN_SEC);
  const rawInfo = probe(raw);
  const wantedSec = Math.min(toVideoSec(endWall), rawInfo.duration || Infinity) - cutSec;

  await fs.mkdir(OUT_DIR, { recursive: true });
  const mp4 = path.join(OUT_DIR, `${scenario.id}.mp4`);
  const jpg = path.join(OUT_DIR, `${scenario.id}.jpg`);
  transcode(raw, mp4, cutSec, wantedSec);
  const info = probe(mp4);
  poster(mp4, jpg, info.duration * 0.4);

  const durationSec = round1(info.duration);
  const steps = driver.marks
    .map((m) => ({ atSec: Math.max(0.1, round1(toVideoSec(m.wall) - cutSec)), label: m.label }))
    .sort((a, b) => a.atSec - b.atSec);

  // Hard checks: anything wrong here makes the run fail.
  const problems = [];
  if (info.codec_name !== 'h264') problems.push(`codec is ${info.codec_name}`);
  if (info.pix_fmt !== 'yuv420p') problems.push(`pix_fmt is ${info.pix_fmt}`);
  if (info.width !== WIDTH || info.height !== HEIGHT) problems.push(`size is ${info.width}x${info.height}`);
  if (info.audioStreams) problems.push('has an audio stream');
  if (steps.length < 2 || steps.length > 5) problems.push(`${steps.length} steps (need 2–5)`);
  if (steps.some((s) => s.atSec >= durationSec)) problems.push('a step starts after the end of the clip');
  if (steps[0].atSec > 0.6) problems.push(`first step starts at ${steps[0].atSec}s (> 0.6s)`);
  if (new Set(steps.map((s) => s.atSec)).size !== steps.length) problems.push('two steps share the same timestamp');
  if (problems.length) throw new Error(`${scenario.id}: ${problems.join(', ')}`);

  const sizeKb = (await fs.stat(mp4)).size / 1024;
  const posterKb = (await fs.stat(jpg)).size / 1024;
  return {
    id: scenario.id,
    sizeKb,
    posterKb,
    leadIn,
    cutSec,
    entry: {
      video: `/demo/qa/${scenario.id}.mp4`,
      poster: `/demo/qa/${scenario.id}.jpg`,
      durationSec,
      width: WIDTH,
      height: HEIGHT,
      steps,
    },
  };
}

async function main() {
  const onlyArg = process.argv.slice(2).find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice('--only='.length).split(',').filter(Boolean) : null;
  const unknown = (only || []).filter((id) => !SCENARIOS.some((s) => s.id === id));
  if (unknown.length) throw new Error(`Unknown clip id(s): ${unknown.join(', ')}`);
  const selected = only ? SCENARIOS.filter((s) => only.includes(s.id)) : SCENARIOS;

  await fs.mkdir(TMP_DIR, { recursive: true });
  const { server, origin } = await startServer();
  const browser = await chromium.launch({ downloadsPath: path.join(TMP_DIR, 'downloads') });
  const results = [];
  try {
    for (const scenario of selected) {
      process.stdout.write(`recording ${scenario.id} … `);
      const result = await recordScenario(browser, origin, scenario);
      results.push(result);
      console.log(`${result.entry.durationSec.toFixed(1)}s, ${result.sizeKb.toFixed(0)} KB`);
    }
  } finally {
    await browser.close();
    server.close();
  }

  // Merge with the existing manifest when only some clips were re-recorded; keep scenario order.
  let previous = {};
  if (only) {
    try { previous = JSON.parse(await fs.readFile(JSON_PATH, 'utf8')); } catch { /* no manifest yet */ }
  }
  const byId = new Map(results.map((r) => [r.id, r.entry]));
  const manifest = {};
  for (const s of SCENARIOS) {
    const entry = byId.get(s.id) ?? previous[s.id];
    if (entry) manifest[s.id] = entry;
  }
  await fs.mkdir(path.dirname(JSON_PATH), { recursive: true });
  await fs.writeFile(JSON_PATH, JSON.stringify(manifest, null, 2) + '\n');

  // Report
  console.log('\nclip id                  duration   mp4 KB   jpg KB   steps');
  console.log('-----------------------  --------  -------  -------  -----');
  for (const r of results) {
    console.log(`${r.id.padEnd(23)}  ${(r.entry.durationSec.toFixed(1) + 's').padStart(8)}  ${r.sizeKb.toFixed(0).padStart(7)}  ${r.posterKb.toFixed(0).padStart(7)}  ${String(r.entry.steps.length).padStart(5)}`);
  }
  const totalKb = results.reduce((s, r) => s + r.sizeKb, 0);
  console.log(`${'total'.padEnd(23)}  ${''.padStart(8)}  ${totalKb.toFixed(0).padStart(7)}`);
  console.log(`\nwrote ${path.relative(ROOT, JSON_PATH)}`);

  const warnings = [];
  for (const r of results) {
    if (r.entry.durationSec < MIN_SEC || r.entry.durationSec > MAX_SEC) warnings.push(`${r.id}: duration ${r.entry.durationSec}s is outside ${MIN_SEC}–${MAX_SEC}s`);
    if (r.sizeKb > MAX_CLIP_KB) warnings.push(`${r.id}: ${r.sizeKb.toFixed(0)} KB is over ${MAX_CLIP_KB} KB`);
  }
  if (totalKb > MAX_TOTAL_KB) warnings.push(`total ${totalKb.toFixed(0)} KB is over ${MAX_TOTAL_KB} KB`);
  for (const w of warnings) console.warn(`warning: ${w}`);
}

main().catch((err) => {
  console.error(`\nrecord.mjs failed: ${err.stack || err}`);
  process.exit(1);
});
