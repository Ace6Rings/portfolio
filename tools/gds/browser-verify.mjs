#!/usr/bin/env node
/**
 * Real headless Chromium CDP verification & benchmark suite for GDS Viewer v2.
 * Drives the real portfolio desktop shell (`index.html`), which hosts `workbench.html`
 * inside its project window iframe. Covers B01–B13, network isolation proofs,
 * failure injection, legacy vs v2 cold/warm benchmarks (SwiftShader WebGL2), and
 * comparison screenshots.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

const BASE_URL = process.env.GDS_VERIFY_URL || 'http://127.0.0.1:3000';
const CHROME_PATH = process.env.CHROME_PATH ||
  '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';
const SHOT_DIR = path.resolve(process.cwd(), '.tmp-gds-shots');
const MODE = process.argv.includes('--bench-only')
  ? 'bench'
  : process.argv.includes('--tests-only')
    ? 'tests'
    : 'all';
const BENCH_RUNS = Number(process.env.GDS_BENCH_RUNS || 5);
const ONLY_ARG = process.argv.find(a => a.startsWith('--only='));
const ONLY_SET = ONLY_ARG ? new Set(ONLY_ARG.slice(7).split(',').map(s => s.trim()).filter(Boolean)) : null;
const want = (...ids) => !ONLY_SET || ids.some(id => ONLY_SET.has(id));

const sleep = ms => new Promise(r => setTimeout(r, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function percentile(arr, p) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
}

function round(n, d = 1) {
  if (n == null || Number.isNaN(n)) return null;
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

// Helper JS snippet returning the frontmost visible project iframe (highest z-index window)
const FRAME_GETTER = `(() => {
  const frames = [...document.querySelectorAll('iframe')];
  const visible = frames.filter(f => {
    const w = f.closest('.win, .window, section');
    return (!w || !w.hidden) && f.getBoundingClientRect().width > 0;
  });
  if (!visible.length) return frames[frames.length - 1] || null;
  visible.sort((a, b) => {
    const za = parseInt(getComputedStyle(a.closest('.win, .window') || a).zIndex || '0', 10) || 0;
    const zb = parseInt(getComputedStyle(b.closest('.win, .window') || b).zIndex || '0', 10) || 0;
    return za - zb;
  });
  return visible[visible.length - 1];
})()`;

async function closeBgWindows(page) {
  await page.eval(`(() => {
    const wins = [...document.querySelectorAll('.win, .window')].filter(w => !w.hidden && w.querySelector('iframe'));
    if (wins.length <= 1) return 0;
    wins.sort((a, b) => (parseInt(getComputedStyle(a).zIndex || '0', 10) || 0) - (parseInt(getComputedStyle(b).zIndex || '0', 10) || 0));
    let closed = 0;
    for (let i = 0; i < wins.length - 1; i++) {
      const btn = wins[i].querySelector('button.close');
      if (btn) { btn.click(); closed++; }
    }
    return closed;
  })()`);
}

function shellUrl(route, v2 = false) {
  return v2 ? `${BASE_URL}/?gdsViewer=v2#${route}` : `${BASE_URL}/#${route}`;
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WS connect timeout')), 10000);
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', err => { clearTimeout(timer); reject(err); }, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        const fns = this.listeners.get(msg.method);
        if (fns) for (const fn of [...fns]) fn(msg.params);
      }
    });
  }

  send(method, params = {}, timeoutMs = 45000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
    return () => this.listeners.get(method)?.delete(fn);
  }

  once(method, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(new Error(`CDP event timeout: ${method}`)); }, timeoutMs);
      const off = this.on(method, params => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  async eval(expression, awaitPromise = true, timeoutMs = 20000) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    }, timeoutMs);
    if (res.exceptionDetails) {
      const txt = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error';
      throw new Error(txt);
    }
    return res.result?.value;
  }

  async inFrame(bodyExpr, awaitPromise = true, timeoutMs = 20000) {
    const wrapped = `(async () => {
      const __frame = ${FRAME_GETTER};
      if (!__frame || !__frame.contentWindow || !__frame.contentDocument) return null;
      const win = __frame.contentWindow;
      const doc = __frame.contentDocument;
      return (${bodyExpr});
    })()`;
    return this.eval(wrapped, awaitPromise, timeoutMs);
  }

  async waitFor(expression, timeoutMs = 15000, intervalMs = 100) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const val = await this.eval(expression, true, 5000);
        if (val) return val;
      } catch {}
      await sleep(intervalMs);
    }
    throw new Error(`waitFor timeout: ${expression.slice(0, 120)}`);
  }

  async close() {
    try { this.ws?.close(); } catch {}
  }
}

async function launchChrome() {
  const port = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gds-cdp-'));
  const args = [
    '--headless',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu-sandbox',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    'about:blank',
  ];
  const proc = spawn(CHROME_PATH, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', d => { stderr += d.toString(); });
  const deadline = Date.now() + 15000;
  let versionInfo = null;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { versionInfo = await r.json(); break; }
    } catch {}
    await sleep(150);
  }
  if (!versionInfo) {
    proc.kill('SIGKILL');
    throw new Error(`Chrome failed to start on port ${port}: ${stderr.slice(0, 400)}`);
  }
  return {
    port,
    proc,
    userDataDir,
    async newPage(width = 1280, height = 800) {
      const res = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
      const info = await res.json();
      const client = new CDPClient(info.webSocketDebuggerUrl);
      await client.connect();
      await client.send('Page.enable');
      await client.send('Runtime.enable');
      await client.send('Network.enable');
      await client.send('Log.enable');
      await client.send('Emulation.setDeviceMetricsOverride', {
        width, height, deviceScaleFactor: 1, mobile: false,
      });
      const rec = {
        requests: [],
        responses: [],
        errors: [],
        consoleErrors: [],
        totalBytes: 0,
        bytesByType: {},
      };
      const reqMap = new Map();
      client.on('Network.requestWillBeSent', p => {
        const entry = {
          id: p.requestId,
          url: p.request.url,
          method: p.request.method,
          type: p.type,
          ts: p.timestamp,
          status: null,
          encodedBytes: 0,
        };
        reqMap.set(p.requestId, entry);
        rec.requests.push(entry);
      });
      client.on('Network.responseReceived', p => {
        const entry = reqMap.get(p.requestId);
        if (entry) {
          entry.status = p.response.status;
          entry.mime = p.response.mimeType;
        }
        rec.responses.push({
          url: p.response.url,
          status: p.response.status,
          fromDiskCache: !!p.response.fromDiskCache,
        });
      });
      client.on('Network.loadingFinished', p => {
        const entry = reqMap.get(p.requestId);
        const bytes = p.encodedDataLength || 0;
        if (entry) entry.encodedBytes = bytes;
        rec.totalBytes += bytes;
        const t = entry?.type || 'Other';
        rec.bytesByType[t] = (rec.bytesByType[t] || 0) + bytes;
      });
      client.on('Runtime.exceptionThrown', p => {
        const txt = p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception';
        rec.errors.push(txt);
      });
      client.on('Runtime.consoleAPICalled', p => {
        if (p.type === 'error') {
          rec.consoleErrors.push(p.args.map(a => a.value ?? a.description ?? '').join(' '));
        }
      });
      client.resetLog = () => {
        rec.requests.length = 0;
        rec.responses.length = 0;
        rec.errors.length = 0;
        rec.consoleErrors.length = 0;
        rec.totalBytes = 0;
        rec.bytesByType = {};
        reqMap.clear();
      };
      client.rec = rec;
      client.closePage = async () => {
        await client.close();
        await fetch(`http://127.0.0.1:${port}/json/close/${info.id}`).catch(() => {});
      };
      return client;
    },
    async shutdown() {
      try { proc.kill('SIGTERM'); } catch {}
      await sleep(300);
      try { proc.kill('SIGKILL'); } catch {}
      fs.rmSync(userDataDir, { recursive: true, force: true });
    },
  };
}

async function takeShot(page, name) {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  const out = path.join(SHOT_DIR, name);
  fs.writeFileSync(out, Buffer.from(data, 'base64'));
  return out;
}

async function navigate(page, url, waitLoad = true) {
  const loaded = waitLoad ? page.once('Page.loadEventFired', 20000).catch(() => null) : null;
  await page.send('Page.navigate', { url });
  if (loaded) await loaded;
}

async function waitDieReady(page, isV2, timeoutMs = 25000) {
  const sel = isV2
    ? `#gds .die[data-ready="true"] canvas:not([hidden])`
    : `#gds .die canvas:not([hidden])`;
  await page.waitFor(`(() => {
    const f = ${FRAME_GETTER};
    return Boolean(f?.contentDocument?.querySelector(${JSON.stringify(sel)}));
  })()`, timeoutMs, 80);
}

async function waitFrames(page, n = 4) {
  await page.inFrame(`new Promise(r => { let i = 0; const f = () => (++i >= ${n} ? r(true) : win.requestAnimationFrame(f)); win.requestAnimationFrame(f); })`);
}

async function getCanvasCenter(page) {
  return page.eval(`(() => {
    const f = ${FRAME_GETTER};
    const fr = f.getBoundingClientRect();
    const cr = f.contentDocument.querySelector('#gds canvas').getBoundingClientRect();
    return { x: fr.left + cr.left + cr.width / 2, y: fr.top + cr.top + cr.height / 2, w: cr.width, h: cr.height };
  })()`);
}

async function dispatchDrag(page, x0, y0, dx, dy, steps = 8, shiftKey = false) {
  const modifiers = shiftKey ? 8 : 0;
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', clickCount: 1, modifiers });
  for (let i = 1; i <= steps; i++) {
    await page.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: x0 + (dx * i) / steps,
      y: y0 + (dy * i) / steps,
      button: 'left',
      buttons: 1,
      modifiers,
    });
    await sleep(25);
  }
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x0 + dx, y: y0 + dy, button: 'left', clickCount: 1, modifiers });
}

async function dispatchWheel(page, x, y, deltaY, steps = 3) {
  for (let i = 0; i < steps; i++) {
    await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY });
    await sleep(40);
  }
}

function checkForbiddenV2Requests(requests) {
  const hits = [];
  for (const r of requests) {
    const u = r.url.toLowerCase();
    const isForbidden =
      u.endsWith('.gds') ||
      u.includes('coords.wasm') ||
      /\/app\.js(\?|$)/.test(u) ||
      u.includes('/quality') ||
      u.includes('/fine/') ||
      u.includes('tiles.js') ||
      (r.method === 'POST' && u.includes('viewport')) ||
      /\/viewer\/metal\.js(\?|$)/.test(u) ||
      /\/viewer\/aceputer\/metal\.js(\?|$)/.test(u) ||
      /\/viewer\/aceputerv2-layout\.js(\?|$)/.test(u) ||
      /\/viewer\/aceputer\/aceputer-layout\.js(\?|$)/.test(u) ||
      /\/viewer\/die\.js(\?|$)/.test(u) ||
      /\/viewer\/layout\.js(\?|$)/.test(u) ||
      /\/viewer\/prisms\.js(\?|$)/.test(u);
    if (isForbidden) hits.push(`${r.method} ${r.url}`);
  }
  return hits;
}

function checkForbiddenLegacyRequests(requests) {
  return requests
    .filter(r => r.url.includes('/viewer/v2/'))
    .map(r => `${r.method} ${r.url}`);
}

function badStatuses(responses) {
  return responses.filter(r => r.status >= 400 && !r.url.includes('favicon')).map(r => `${r.status} ${r.url}`);
}

async function runTests(chrome) {
  const results = {};
  const record = (id, pass, detail) => {
    results[id] = { pass, detail };
    console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  };

  // B01: Non-PCB routes load zero viewer/v2 tiles or .gds requests
  if (want('B01')) {
    const page = await chrome.newPage(1280, 800);
    try {
      const checks = [];
      for (const [url, allowManagerOverview] of [
        [shellUrl('welcome', true), false],
        [shellUrl('simple', true), false],
        [shellUrl('report/aceputer', true), true],
      ]) {
        page.resetLog();
        await navigate(page, url);
        await sleep(600);
        const hits = page.rec.requests.filter(r =>
          r.url.includes('/tiles/') || r.url.endsWith('.gds') || (!allowManagerOverview && (r.url.includes('/viewer/v2/') || r.url.endsWith('overview.bin')))
        );
        checks.push({
          url,
          unexpectedHits: hits.map(r => r.url),
          note: allowManagerOverview ? 'pc/shell.js auto-opens Project Manager preview behind report' : undefined,
          errors: page.rec.errors.length,
        });
      }
      const ok = checks.every(c => c.unexpectedHits.length === 0 && c.errors === 0);
      record('B01', ok, checks);
    } finally {
      await page.closePage();
    }
  }

  // B02 + B11: Direct PCB routes (legacy default and v2 opt-in) + network proofs
  if (want('B02', 'B11')) {
    const cases = [
      { label: 'legacy-aceputer', url: shellUrl('pcb/aceputer', false), v2: false },
      { label: 'legacy-aceputerv2', url: shellUrl('pcb/aceputerv2', false), v2: false },
      { label: 'v2-aceputer', url: shellUrl('pcb/aceputer', true), v2: true },
      { label: 'v2-aceputerv2', url: shellUrl('pcb/aceputerv2', true), v2: true },
    ];
    const b02Details = [];
    const b11Details = [];
    let b02Ok = true;
    let b11Ok = true;
    for (const c of cases) {
      const page = await chrome.newPage(1280, 800);
      try {
        await page.send('Network.setCacheDisabled', { cacheDisabled: true });
        await navigate(page, c.url);
        await waitDieReady(page, c.v2, 30000);
        await waitFrames(page, 8);
        const info = await page.inFrame(`(() => {
          const die = doc.querySelector('#gds .die');
          const canvas = die?.querySelector('canvas');
          return {
            ready: die?.dataset?.ready || null,
            canvasVisible: canvas ? !canvas.hidden : false,
            w: canvas?.width || 0,
            h: canvas?.height || 0,
            stats: win.__gdsV2Stats ? { mounted: win.__gdsV2Stats().mounted, lastError: win.__gdsV2Stats().lastError } : null,
          };
        })()`);
        const bad = badStatuses(page.rec.responses);
        const ok = info.canvasVisible && info.w > 0 && info.h > 0 && bad.length === 0 && page.rec.errors.length === 0 && (!c.v2 || info.ready === 'true');
        b02Details.push({ label: c.label, ok, info, bad, errors: page.rec.errors });
        if (!ok) b02Ok = false;

        await takeShot(page, `${c.label}-assembled.png`);

        const forbidden = c.v2
          ? checkForbiddenV2Requests(page.rec.requests)
          : checkForbiddenLegacyRequests(page.rec.requests);
        b11Details.push({ label: c.label, forbidden, reqCount: page.rec.requests.length });
        if (forbidden.length) b11Ok = false;
      } catch (err) {
        b02Ok = false;
        b02Details.push({ label: c.label, ok: false, error: err.message });
      } finally {
        await page.closePage();
      }
    }
    record('B02', b02Ok, b02Details);
    record('B11', b11Ok, b11Details);
  }

  // B03: Manager -> PCB -> Reset -> Editor/Report (verify RAF/draw pause when hidden/editor)
  if (want('B03')) {
    const page = await chrome.newPage(1280, 800);
    try {
      await navigate(page, shellUrl('project/aceputer', true));
      await waitDieReady(page, true, 30000);
      // Switch to PCB inside the same project window
      await page.inFrame(`win.showPage('pcb/aceputer')`);
      await sleep(500);
      const resetClicked = await page.inFrame(`(() => {
        const b = doc.querySelector('[data-cmd="reset"]');
        if (b && !b.disabled) { b.click(); return true; }
        return false;
      })()`);
      await sleep(300);
      // Switch this same iframe into schematic editor mode -> viewer must pause drawing
      await page.inFrame(`win.showPage('schematic/aceputer')`);
      await sleep(500);
      const before = await page.inFrame(`win.__gdsV2Stats?.()?.viewer?.drawCount ?? -1`);
      await sleep(600);
      const after = await page.inFrame(`win.__gdsV2Stats?.()?.viewer?.drawCount ?? -1`);
      const bodyEditor = await page.inFrame(`doc.body.classList.contains('editor')`);
      await page.inFrame(`win.showPage('report/aceputer')`);
      await sleep(400);
      const hasReport = await page.inFrame(`doc.querySelectorAll('#copy h2, #copy p').length > 0`);
      const ok = resetClicked && bodyEditor && hasReport && before >= 0 && before === after && page.rec.errors.length === 0;
      record('B03', ok, { resetClicked, bodyEditor, drawsBefore: before, drawsAfter: after, hasReport, errors: page.rec.errors });
    } catch (err) {
      record('B03', false, err.message);
    } finally {
      await page.closePage();
    }
  }

  // B04: 20x rapid A->B->A switches (including mid-load aborts)
  if (want('B04')) {
    const page = await chrome.newPage(1280, 800);
    try {
      await navigate(page, shellUrl('pcb/aceputer', true));
      await waitDieReady(page, true, 30000);
      await closeBgWindows(page);
      const projMap = {
        aceputer: { id: 'aceputer', title: 'Aceputer', preview: 'viewer/aceputer/aceputer-preview.webp' },
        aceputerv2: { id: 'aceputerv2', title: 'AceputerV2', preview: 'viewer/aceputerv2-preview.webp' },
      };
      const seq = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 'aceputerv2' : 'aceputer'));
      for (const id of seq) {
        await page.inFrame(`win.showDie(${JSON.stringify(projMap[id])})`);
        await sleep(35);
      }
      await waitDieReady(page, true, 30000);
      await waitFrames(page, 4);
      const state = await page.inFrame(`(() => {
        const s = win.__gdsV2Stats();
        return {
          mounted: s.mounted,
          dieCount: doc.querySelectorAll('#gds > .die').length,
          canvasCount: doc.querySelectorAll('#gds canvas').length,
          lastError: s.lastError,
          cpuBytes: s.viewer?.layout?.cpuCacheBytes ?? null,
          gpuBytes: s.viewer?.layout?.gpu?.totalBytes ?? s.viewer?.layout?.gpu?.bytes ?? null,
        };
      })()`);
      const expected = seq[seq.length - 1];
      const ok = state.mounted === expected && state.dieCount === 1 && state.canvasCount === 1 && !state.lastError && page.rec.errors.length === 0;
      record('B04', ok, { expected, ...state, errors: page.rec.errors });
    } catch (err) {
      record('B04', false, err.message);
    } finally {
      await page.closePage();
    }
  }

  // B05 + B06 + B07 + B08: Controls, visual shots (exploded/top/zoomed), layers/palette/spacing, perf mode, expand modal & shortcuts
  if (want('B05', 'B06', 'B07', 'B08')) {
    const page = await chrome.newPage(1280, 800);
    try {
      await navigate(page, shellUrl('pcb/aceputerv2', true));
      await waitDieReady(page, true, 30000);
      await closeBgWindows(page);
      await waitFrames(page, 6);
      const rect = await getCanvasCenter(page);

      // Initial state in portfolio is exploded (button reads "Assemble"); click to assemble -> "Explode"
      const beforeZoom = await page.inFrame(`doc.querySelector('#gds output')?.textContent`);
      const beforeScale = await page.inFrame(`doc.querySelector('#gds .die-scale')?.textContent`);
      const initBtnText = await page.inFrame(`doc.querySelector('#gds [data-action="explode"] span')?.textContent`);
      await page.inFrame(`doc.querySelector('#gds [data-action="explode"]').click()`);
      await sleep(750);
      await waitFrames(page, 4);
      const afterToggleText = await page.inFrame(`doc.querySelector('#gds [data-action="explode"] span')?.textContent`);

      // Re-explode + Top
      await page.inFrame(`doc.querySelector('#gds [data-action="explode"]').click()`);
      await sleep(700);
      await page.inFrame(`doc.querySelector('#gds [data-action="top"]').click()`);
      await sleep(650);
      await waitFrames(page, 4);

      // Reset, drag rotate, shift-drag pan, zoom in to trigger detail mesh
      await page.inFrame(`doc.querySelector('#gds [data-action="reset"]').click()`);
      await sleep(450);
      await dispatchDrag(page, rect.x, rect.y, 120, -40, 6, false);
      await dispatchDrag(page, rect.x, rect.y, -40, 30, 5, true);
      for (let i = 0; i < 6; i++) {
        await page.inFrame(`doc.querySelector('#gds [data-action="in"]').click()`);
        await sleep(50);
      }
      await dispatchWheel(page, rect.x, rect.y, -300, 4);
      await sleep(1600);
      await waitFrames(page, 4);
      const afterZoom = await page.inFrame(`doc.querySelector('#gds output')?.textContent`);
      const afterScale = await page.inFrame(`doc.querySelector('#gds .die-scale')?.textContent`);
      const dataMesh = await page.inFrame(`doc.querySelector('#gds canvas')?.hasAttribute('data-mesh')`);

      const b05Ok = initBtnText !== afterToggleText && beforeZoom !== afterZoom && page.rec.errors.length === 0;
      record('B05', b05Ok, { initBtnText, afterToggleText, beforeZoom, afterZoom, beforeScale, afterScale, dataMesh });

      // B06: Toggle Via 1 visibility by aria-label, isolate Metal 2, restore all, palette & spacing, restore defaults
      const b06Res = await page.inFrame(`(() => {
        const items = [...doc.querySelectorAll('#gds .die-layers input[type="checkbox"]')];
        const via1 = items.find(i => (i.getAttribute('aria-label') || '').includes('Via 1'));
        const metal2Btn = [...doc.querySelectorAll('#gds .die-layers button')].find(b => b.textContent.trim() === 'Metal 2');
        const allBtn = [...doc.querySelectorAll('#gds .die-layers button')].find(b => b.textContent.trim() === 'All layers');
        if (!via1 || !metal2Btn || !allBtn) return { ok: false, count: items.length, hasVia1: Boolean(via1), hasM2: Boolean(metal2Btn), hasAll: Boolean(allBtn) };
        const viaBefore = via1.checked;
        via1.click();
        const viaAfter = via1.checked;
        metal2Btn.click();
        const isoPressed = metal2Btn.getAttribute('aria-pressed') === 'true';
        const soloMid = win.__gdsV2Stats()?.viewer?.solo ?? -1;
        allBtn.click();
        const allPressed = allBtn.getAttribute('aria-pressed') === 'true';
        const soloAfter = win.__gdsV2Stats()?.viewer?.solo ?? -9;
        const restoredCount = items.filter(i => i.checked).length;
        doc.querySelector('#gds [data-action="customize"]').click();
        const palettes = [...doc.querySelectorAll('#gds .die-palettes button')];
        palettes[1]?.click();
        const spacing = doc.querySelector('#gds .die-spacing input');
        spacing.value = '200';
        spacing.dispatchEvent(new win.Event('input', { bubbles: true }));
        const spacingMid = spacing.value;
        doc.querySelector('#gds [data-action="defaults"]').click();
        const spacingReset = spacing.value;
        doc.querySelector('#gds [data-action="dismiss"]').click();
        return {
          ok: viaBefore !== viaAfter && isoPressed && soloMid >= 0 && allPressed && soloAfter === -1 && restoredCount >= 7 && spacingMid === '200' && spacingReset === '100',
          viaBefore, viaAfter, isoPressed, soloMid, allPressed, soloAfter, restoredCount, spacingMid, spacingReset, layerCount: items.length,
        };
      })()`);
      record('B06', b06Res.ok, b06Res);

      // B07: Toggle Performance mode <-> quality repeatedly during zoom
      const beforeReqCount = page.rec.requests.length;
      for (let i = 0; i < 6; i++) {
        await page.inFrame(`doc.querySelector('#gds .die-mode input').click()`);
        await dispatchWheel(page, rect.x, rect.y, i % 2 === 0 ? -120 : 120, 1);
        await sleep(100);
      }
      await waitFrames(page, 4);
      const badB07 = checkForbiddenV2Requests(page.rec.requests.slice(beforeReqCount));
      record('B07', badB07.length === 0 && page.rec.errors.length === 0, {
        toggled: 6, newReqs: page.rec.requests.length - beforeReqCount, forbidden: badB07,
      });

      // B08: Expand modal, resize, close dialog, theme toggle, keyboard shortcuts
      await page.inFrame(`(() => { const b = doc.querySelector('#gds [data-action="expand"]'); b.focus(); b.click(); })()`);
      await sleep(300);
      const expandedOpen = await page.inFrame(`Boolean(doc.querySelector('#expanded-die')?.open)`);
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 700, deviceScaleFactor: 1, mobile: false });
      await waitFrames(page, 3);
      await page.inFrame(`doc.querySelector('#expanded-die')?.close()`);
      await sleep(250);
      const expandedClosed = await page.inFrame(`!doc.querySelector('#expanded-die')?.open`);
      const focusBack = await page.inFrame(`doc.activeElement?.getAttribute('data-action')`);
      await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      const darkBefore = await page.inFrame(`doc.documentElement.classList.contains('dark')`);
      await page.inFrame(`doc.querySelector('#gds .theme-switch').click()`);
      const darkAfter = await page.inFrame(`doc.documentElement.classList.contains('dark')`);
      await page.inFrame(`doc.querySelector('#gds .theme-switch').click()`);
      // Keyboard shortcuts directly dispatched on canvas
      await page.inFrame(`(() => {
        const c = doc.querySelector('#gds canvas');
        c.focus();
        for (const [key, code] of [['e','KeyE'],['t','KeyT'],['+','Equal'],['-','Minus'],['ArrowRight','ArrowRight'],['r','KeyR']]) {
          c.dispatchEvent(new win.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
        }
      })()`);
      await waitFrames(page, 4);
      const b08Ok = expandedOpen && expandedClosed && darkBefore !== darkAfter && page.rec.errors.length === 0;
      record('B08', b08Ok, { expandedOpen, expandedClosed, focusBack, darkBefore, darkAfter, errors: page.rec.errors });
    } catch (err) {
      for (const k of ['B05', 'B06', 'B07', 'B08']) if (!results[k]) record(k, false, err.message);
    } finally {
      await page.closePage();
    }
  }

  // Legacy exploded screenshot for visual parity comparison
  if (want('SHOT')) {
    const page = await chrome.newPage(1280, 800);
    try {
      await navigate(page, shellUrl('pcb/aceputerv2', false));
      await waitDieReady(page, false, 30000);
      await closeBgWindows(page);
      await waitFrames(page, 6);
      await page.inFrame(`doc.querySelector('#gds [data-action="explode"]')?.click()`);
      await sleep(800);
      await waitFrames(page, 6);
      await takeShot(page, 'legacy-aceputerv2-exploded.png');
    } catch {} finally {
      await page.closePage();
    }
  }

  // B09: Mobile viewports (375x812 and 320x640)
  if (want('B09')) {
    const page = await chrome.newPage(375, 812);
    try {
      const checks = [];
      for (const [w, h] of [[375, 812], [320, 640]]) {
        await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
        await navigate(page, shellUrl('pcb/aceputer', true));
        await waitDieReady(page, true, 25000);
        await closeBgWindows(page);
        await waitFrames(page, 5);
        const info = await page.eval(`(() => {
          const f = ${FRAME_GETTER};
          const d = f?.contentDocument;
          return {
            outerScrollW: document.documentElement.scrollWidth,
            innerW: window.innerWidth,
            frameScrollW: d?.documentElement?.scrollWidth ?? 0,
            frameInnerW: f?.contentWindow?.innerWidth ?? 0,
            hasControls: Boolean(d?.querySelector('#gds [data-action="reset"]') && d?.querySelector('#gds [data-action="explode"]')),
          };
        })()`);
        checks.push({
          viewport: `${w}x${h}`,
          ...info,
          ok: info.outerScrollW <= info.innerW + 1 && info.hasControls,
        });
      }
      record('B09', checks.every(c => c.ok), checks);
    } catch (err) {
      record('B09', false, err.message);
    } finally {
      await page.closePage();
    }
  }

  // B10: Failure injection (delayed manifest, 404 tile, corrupt tile, disabled localStorage, missing DecompressionStream)
  if (want('B10')) {
    const b10Details = {};

    // 10a: Delayed manifest keeps preview visible
    {
      const page = await chrome.newPage(1280, 800);
      try {
        await page.send('Fetch.enable', { patterns: [{ urlPattern: '*manifest.json*' }] });
        const held = [];
        page.on('Fetch.requestPaused', p => { held.push(p.requestId); });
        await navigate(page, shellUrl('pcb/aceputer', true), false);
        await page.waitFor(`(() => { const f = ${FRAME_GETTER}; return Boolean(f?.contentDocument?.querySelector('#gds .die img:not([hidden])')); })()`, 15000, 50);
        await sleep(300);
        const previewVisibleWhileHeld = await page.inFrame(`(() => {
          const img = doc.querySelector('#gds .die img');
          return Boolean(img && !img.hidden && img.getAttribute('src'));
        })()`);
        await page.send('Fetch.disable');
        for (const id of held) await page.send('Fetch.continueRequest', { requestId: id }).catch(() => {});
        // Reload cleanly or just wait — disabling Fetch won't auto-continue paused reqs, so verify preview held
        b10Details.delayedManifest = { ok: previewVisibleWhileHeld, previewVisibleWhileHeld, interceptedCount: held.length };
      } catch (err) {
        b10Details.delayedManifest = { ok: false, error: err.message };
      } finally {
        await page.closePage();
      }
    }

    // 10b: 404 tile -> degraded/retry message, bounded retries (no spam)
    {
      const page = await chrome.newPage(1280, 800);
      try {
        let tile404Count = 0;
        await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/tiles/10*.bin*' }] });
        page.on('Fetch.requestPaused', p => {
          tile404Count++;
          page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 404, body: '' }).catch(() => {});
        });
        await navigate(page, shellUrl('pcb/aceputer', true));
        await waitDieReady(page, true, 25000);
        await closeBgWindows(page);
        for (let i = 0; i < 8; i++) {
          await page.inFrame(`doc.querySelector('#gds [data-action="in"]').click()`);
          await sleep(50);
        }
        await sleep(2200);
        const stats = await page.inFrame(`(() => {
          const s = win.__gdsV2Stats()?.viewer;
          return {
            statusHidden: doc.querySelector('#gds .die-status')?.hidden ?? true,
            statusText: doc.querySelector('#gds .die-status')?.textContent || '',
            degradedReason: s?.degradedReason || '',
            failedTiles: s?.layout?.failedTiles ?? null,
          };
        })()`);
        const ok = tile404Count > 0 && tile404Count <= 30 && (Boolean(stats.degradedReason) || stats.failedTiles > 0 || !stats.statusHidden) && page.rec.errors.length === 0;
        b10Details.tile404 = { ok, tile404Count, ...stats, uncaught: page.rec.errors.length };
      } catch (err) {
        b10Details.tile404 = { ok: false, error: err.message };
      } finally {
        await page.closePage();
      }
    }

    // 10c: Corrupt tile bytes -> graceful rejection, no crash
    {
      const page = await chrome.newPage(1280, 800);
      try {
        await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/tiles/11*.bin*' }] });
        page.on('Fetch.requestPaused', p => {
          page.send('Fetch.fulfillRequest', {
            requestId: p.requestId,
            responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'application/octet-stream' }],
            body: Buffer.from('not-valid-zlib-tile-bytes').toString('base64'),
          }).catch(() => {});
        });
        await navigate(page, shellUrl('pcb/aceputer', true));
        await waitDieReady(page, true, 25000);
        await closeBgWindows(page);
        for (let i = 0; i < 8; i++) {
          await page.inFrame(`doc.querySelector('#gds [data-action="in"]').click()`);
          await sleep(50);
        }
        await sleep(2000);
        const status = await page.inFrame(`(() => {
          const s = win.__gdsV2Stats()?.viewer;
          return {
            failedTiles: s?.layout?.failedTiles ?? 0,
            degradedReason: s?.degradedReason || '',
            statusText: doc.querySelector('#gds .die-status')?.textContent || '',
          };
        })()`);
        b10Details.corruptTile = { ok: page.rec.errors.length === 0, ...status, uncaught: page.rec.errors.length };
      } catch (err) {
        b10Details.corruptTile = { ok: false, error: err.message };
      } finally {
        await page.closePage();
      }
    }

    // 10d: Disabled localStorage
    {
      const page = await chrome.newPage(1280, 800);
      try {
        await page.send('Page.addScriptToEvaluateOnNewDocument', {
          source: `Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Blocked', 'SecurityError'); } });`,
        });
        await navigate(page, shellUrl('pcb/aceputer', true));
        await waitDieReady(page, true, 25000);
        b10Details.disabledLocalStorage = { ok: page.rec.errors.length === 0, uncaught: page.rec.errors.length };
      } catch (err) {
        b10Details.disabledLocalStorage = { ok: false, error: err.message };
      } finally {
        await page.closePage();
      }
    }

    // 10e: Missing DecompressionStream -> preview fallback & status message, zero crash
    {
      const page = await chrome.newPage(1280, 800);
      try {
        await page.send('Page.addScriptToEvaluateOnNewDocument', {
          source: `try { delete window.DecompressionStream; } catch {} try { Object.defineProperty(window, 'DecompressionStream', { configurable: true, value: undefined }); } catch {}`,
        });
        await navigate(page, shellUrl('pcb/aceputer', true));
        await sleep(2500);
        const info = await page.inFrame(`({
          previewVisible: Boolean(doc.querySelector('#gds .die img:not([hidden])')),
          statusText: doc.querySelector('#gds .die-status')?.textContent || '',
          lastError: win.__gdsV2Stats?.()?.lastError || null,
        })`);
        b10Details.missingDecompressionStream = {
          ok: info.previewVisible && page.rec.errors.length === 0,
          ...info,
          uncaught: page.rec.errors.length,
        };
      } catch (err) {
        b10Details.missingDecompressionStream = { ok: false, error: err.message };
      } finally {
        await page.closePage();
      }
    }

    record('B10', Object.values(b10Details).every(d => d.ok), b10Details);
  }

  // B12: Two project windows open in desktop shell, close one while loading
  if (want('B12')) {
    const page = await chrome.newPage(1280, 800);
    try {
      await navigate(page, shellUrl('pcb/aceputer', true));
      await waitDieReady(page, true, 25000);
      await page.eval(`location.hash = 'pcb/aceputerv2'`);
      await sleep(150);
      const closedOne = await page.eval(`(() => {
        const btns = [...document.querySelectorAll('button.close')];
        if (btns[0]) { btns[0].click(); return true; }
        return false;
      })()`);
      await sleep(1200);
      const frames = await page.eval(`document.querySelectorAll('iframe').length`);
      record('B12', page.rec.errors.length === 0, { closedOne, remainingIframes: frames, uncaught: page.rec.errors.length });
    } catch (err) {
      record('B12', false, err.message);
    } finally {
      await page.closePage();
    }
  }

  // B13: Schematic & report routes render cleanly
  if (want('B13')) {
    const page = await chrome.newPage(1280, 800);
    try {
      await navigate(page, shellUrl('schematic/aceputer', false));
      await sleep(1000);
      const editorSvg = await page.inFrame(`doc.querySelectorAll('#paper > *').length`);
      await navigate(page, shellUrl('report/aceputerv2', false));
      await sleep(1000);
      const reportTitle = await page.inFrame(`doc.querySelector('#report h1')?.textContent || ''`);
      const reportBlocks = await page.inFrame(`doc.querySelectorAll('#copy p, #copy h2').length`);
      const ok = editorSvg > 0 && reportTitle.length > 0 && reportBlocks > 3 && page.rec.errors.length === 0;
      record('B13', ok, { editorSvg, reportTitle, reportBlocks, uncaught: page.rec.errors.length });
    } catch (err) {
      record('B13', false, err.message);
    } finally {
      await page.closePage();
    }
  }

  return results;
}

async function runSingleBench(page, { url, v2, cold }) {
  page.resetLog();
  await page.send('Network.setCacheDisabled', { cacheDisabled: cold });
  if (cold) await page.send('Network.clearBrowserCache');

  const t0 = Date.now();
  await navigate(page, url, false);

  let previewMs = null;
  try {
    await page.waitFor(`(() => { const f = ${FRAME_GETTER}; return Boolean(f?.contentDocument?.querySelector('#gds .die img[src]')); })()`, 15000, 30);
    previewMs = Date.now() - t0;
  } catch {}

  await waitDieReady(page, v2, 30000);
  const readyMs = Date.now() - t0;
  const initialTransferBytes = page.rec.totalBytes;
  const initialRequests = page.rec.requests.length;

  // Close-zoom detail settle
  const zoomStart = Date.now();
  for (let i = 0; i < 6; i++) {
    await page.inFrame(`doc.querySelector('#gds [data-action="in"]')?.click()`);
    await sleep(40);
  }
  if (v2) {
    await page.waitFor(`(() => {
      const f = ${FRAME_GETTER};
      const l = f?.contentWindow?.__gdsV2Stats?.()?.viewer?.layout;
      return l && l.inflight === 0 && l.queued === 0 && (l.cachedTiles > 0 || l.failedTiles > 0);
    })()`, 25000, 100).catch(() => null);
  } else {
    await sleep(2000);
  }
  await waitFrames(page, 3);
  const detailSettleMs = Date.now() - zoomStart;

  // 5s scripted drag/zoom frame timing
  const rect = await getCanvasCenter(page);
  await page.inFrame(`(() => {
    win.__gdsBenchDeltas = [];
    win.__gdsBenchStop = false;
    let last = win.performance.now();
    const tick = now => {
      const dt = now - last;
      win.__gdsBenchDeltas.push(dt);
      last = now;
      if (!win.__gdsBenchStop) win.requestAnimationFrame(tick);
    };
    win.requestAnimationFrame(tick);
    return true;
  })()`);
  const interactStart = Date.now();
  let step = 0;
  while (Date.now() - interactStart < 5000) {
    await dispatchDrag(page, rect.x, rect.y, step % 2 === 0 ? 70 : -70, step % 2 === 0 ? -25 : 25, 4, false);
    await dispatchWheel(page, rect.x, rect.y, step % 2 === 0 ? -120 : 120, 1);
    step++;
  }
  const deltas = await page.inFrame(`(() => { win.__gdsBenchStop = true; return win.__gdsBenchDeltas || []; })()`);
  const stats = v2 ? await page.inFrame(`win.__gdsV2Stats?.()?.viewer || null`) : null;

  return {
    previewMs,
    readyMs,
    detailSettleMs,
    initialTransferBytes,
    initialRequests,
    totalTransferBytes: page.rec.totalBytes,
    totalRequests: page.rec.requests.length,
    medianFrameMs: round(median(deltas)),
    p95FrameMs: round(percentile(deltas, 95)),
    frameSamples: deltas.length,
    cpuBytes: stats?.layout?.cpuCacheBytes ?? null,
    gpuBytes: stats?.layout?.gpu?.totalBytes ?? stats?.layout?.gpu?.bytes ?? null,
    cachedTiles: stats?.layout?.cachedTiles ?? null,
  };
}

async function runBenchmarks(chrome) {
  const configs = [
    { id: 'aceputer', engine: 'legacy', v2: false, url: shellUrl('pcb/aceputer', false) },
    { id: 'aceputer', engine: 'v2', v2: true, url: shellUrl('pcb/aceputer', true) },
    { id: 'aceputerv2', engine: 'legacy', v2: false, url: shellUrl('pcb/aceputerv2', false) },
    { id: 'aceputerv2', engine: 'v2', v2: true, url: shellUrl('pcb/aceputerv2', true) },
  ];
  const summary = {
    renderer: 'headless-chromium-swiftshader (software WebGL2; hardware GPU timing unverified)',
    runsPerCondition: BENCH_RUNS,
    results: {},
  };

  for (const cfg of configs) {
    const key = `${cfg.id}:${cfg.engine}`;
    summary.results[key] = { cold: [], warm: [] };
    const page = await chrome.newPage(1280, 800);
    try {
      for (const cacheMode of ['cold', 'warm']) {
        if (cacheMode === 'warm') {
          await runSingleBench(page, { url: cfg.url, v2: cfg.v2, cold: false });
        }
        const trials = [];
        for (let i = 0; i < BENCH_RUNS; i++) {
          const r = await runSingleBench(page, { url: cfg.url, v2: cfg.v2, cold: cacheMode === 'cold' });
          trials.push(r);
          console.log(`[BENCH] ${key} ${cacheMode} #${i + 1}: preview=${r.previewMs}ms ready=${r.readyMs}ms settle=${r.detailSettleMs}ms initBytes=${r.initialTransferBytes} reqs=${r.initialRequests} p50=${r.medianFrameMs}ms p95=${r.p95FrameMs}ms`);
        }
        summary.results[key][cacheMode] = {
          trials,
          median: {
            previewMs: round(median(trials.map(t => t.previewMs).filter(v => v != null))),
            readyMs: round(median(trials.map(t => t.readyMs))),
            detailSettleMs: round(median(trials.map(t => t.detailSettleMs))),
            initialTransferBytes: round(median(trials.map(t => t.initialTransferBytes)), 0),
            initialRequests: round(median(trials.map(t => t.initialRequests)), 0),
            totalTransferBytes: round(median(trials.map(t => t.totalTransferBytes)), 0),
            medianFrameMs: round(median(trials.map(t => t.medianFrameMs))),
            p95FrameMs: round(median(trials.map(t => t.p95FrameMs))),
            cpuBytes: round(median(trials.map(t => t.cpuBytes).filter(v => v != null)), 0),
            gpuBytes: round(median(trials.map(t => t.gpuBytes).filter(v => v != null)), 0),
          },
        };
      }
    } finally {
      await page.closePage();
    }
  }
  return summary;
}

async function main() {
  const chrome = await launchChrome();
  const report = { timestamp: new Date().toISOString(), baseUrl: BASE_URL, tests: null, benchmarks: null };
  try {
    if (MODE === 'all' || MODE === 'tests') {
      report.tests = await runTests(chrome);
    }
    if (MODE === 'all' || MODE === 'bench') {
      report.benchmarks = await runBenchmarks(chrome);
    }
  } finally {
    await chrome.shutdown();
  }
  const outName = MODE === 'bench' ? '.tmp-gds-bench.json' : '.tmp-gds-tests.json';
  const outPath = path.resolve(process.cwd(), outName);
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n');
  console.log(`REPORT_WRITTEN ${outPath}`);
  if (report.tests) {
    const failed = Object.entries(report.tests).filter(([, v]) => !v.pass);
    if (failed.length) {
      console.error(`FAILED_TESTS: ${failed.map(([k]) => k).join(', ')}`);
      process.exitCode = 1;
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
