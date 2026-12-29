#!/usr/bin/env node
/**
 * Zero-dependency headless Chrome CDP smoke test runner.
 * Uses preinstalled Google Chrome + Node 22 built-in WebSocket (no Playwright download required).
 * Boots index.html, clicks through Demo -> Roadmap -> Weekly Ops -> Quick Alloc (standard & 12-week overview)
 * -> Health -> Projects -> Setup -> Data & Sync, and asserts:
 *   - 0 console errors
 *   - 0 uncaught exceptions
 *   - Compact Quick Alloc popover stays inside viewport bounds (not clipped)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const CHROME_BIN = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find(p => fs.existsSync(p));
if (!CHROME_BIN) {
  console.error('No Chromium/Chrome binary found.');
  process.exit(1);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function waitForDevTools(port, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch (_e) {}
    await sleep(150);
  }
  throw new Error('Timed out waiting for Chrome DevTools endpoint.');
}

async function run() {
  const root = process.cwd();
  const srv = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const filePath = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404); res.end(); return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  const appUrl = `http://127.0.0.1:${port}/index.html`;

  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const chrome = spawn(CHROME_BIN, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--window-size=1440,900',
    `--remote-debugging-port=${cdpPort}`,
    appUrl,
  ], { stdio: 'ignore' });

  const consoleErrors = [];
  const pageErrors = [];
  let ws = null;

  try {
    const wsUrl = await waitForDevTools(cdpPort);
    ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });

    let seq = 1;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(msg.params?.exceptionDetails?.text || 'Uncaught exception');
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const txt = (msg.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(txt);
      }
    });

    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = seq++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalJs = async (expression) => {
      const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (res.exceptionDetails) {
        throw new Error(`Eval error: ${res.exceptionDetails.text}`);
      }
      return res.result ? res.result.value : undefined;
    };

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Log.enable');
    await sleep(1200);

    // Dismiss landing showcase if open and turn on Demo Mode
    const report = await evalJs(`(async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const lp = document.getElementById('ppLandingOverlay');
      if (lp && typeof closeLandingShowcase === 'function') closeLandingShowcase();
      const splash = document.getElementById('ppLaunchSplash');
      if (splash && typeof ppDismissLaunchSplash === 'function') ppDismissLaunchSplash();
      if (typeof toggleDemoMode === 'function' && !ui.demoMode) toggleDemoMode();
      else { ui.demoMode = true; if (typeof renderAll === 'function') renderAll(); }
      await wait(150);

      // 1. Roadmap + always-visible Quick Alloc button check
      if (typeof switchTab === 'function') switchTab('matrix');
      ui.timeUnit = 'week'; ui.horizon = 4; renderMatrix();
      await wait(80);
      const stdQaBtn = document.querySelector('[data-pp-quick-alloc-btn="1"]');
      const stdQaVisible = Boolean(stdQaBtn && stdQaBtn.getBoundingClientRect().width > 0);

      // 2. Weekly Ops toggle ON and OFF
      ppToggleWeeklyOps(true);
      await wait(80);
      const wopsActive = Boolean(ui.weeklyOpsFocusMode && document.documentElement.classList.contains('pp-weekly-ops-focus'));
      ppToggleWeeklyOps(false);
      await wait(80);
      const wopsExited = Boolean(!ui.weeklyOpsFocusMode && !document.documentElement.classList.contains('pp-weekly-ops-focus'));

      // 3. 12-week Overview Quick Alloc fixed popover bounds check
      ui.horizon = 12; ui.axis = 'department'; renderMatrix();
      await wait(80);
      const ovBtns = document.querySelectorAll('[data-pp-quick-alloc-btn="1"]');
      let ovPopoverOk = false;
      if (ovBtns.length > 0) {
        const lastBtn = ovBtns[ovBtns.length - 1];
        lastBtn.click();
        await wait(40);
        const box = document.querySelector('.pp-quick-alloc-box');
        if (box) {
          const r = box.getBoundingClientRect();
          const cs = getComputedStyle(box);
          ovPopoverOk = cs.position === 'fixed' && r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0 && r.bottom <= window.innerHeight + 1;
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          await wait(30);
          ovPopoverOk = ovPopoverOk && !document.querySelector('.pp-quick-alloc-box');
        }
      }

      // 4. Tab traversal: Health, Projects, Setup, Sync
      const tabsVisited = [];
      for (const tab of ['health', 'projects', 'data', 'sync']) {
        if (typeof switchTab === 'function') switchTab(tab);
        await wait(80);
        tabsVisited.push(tab);
      }
      const healthHas7w = Number(ui.healthHorizon) === 7;
      const versionStr = (typeof PP_BUILD_INFO !== 'undefined' && PP_BUILD_INFO.version) || '';
      return { stdQaVisible, wopsActive, wopsExited, ovBtnCount: ovBtns.length, ovPopoverOk, tabsVisited, healthHas7w, versionStr };
    })()`);

    console.log('Chrome smoke report:', JSON.stringify(report));

    if (consoleErrors.length > 0) {
      throw new Error(`Console errors (${consoleErrors.length}): ${consoleErrors.join(' | ')}`);
    }
    if (pageErrors.length > 0) {
      throw new Error(`Uncaught exceptions (${pageErrors.length}): ${pageErrors.join(' | ')}`);
    }
    if (!report.stdQaVisible) throw new Error('Standard Quick Alloc button not visible.');
    if (!report.wopsActive || !report.wopsExited) throw new Error('Weekly Ops toggle ON/OFF failed.');
    if (report.ovBtnCount < 1 || !report.ovPopoverOk) throw new Error('12-week Overview Quick Alloc popover failed viewport/Escape check.');
    if (!report.healthHas7w) throw new Error('Health default horizon is not 7 weeks.');
    if (report.versionStr !== 'v10.4-secure') throw new Error(`Unexpected version: ${report.versionStr}`);

    console.log('✅ Headless Chrome smoke test passed (0 console errors, 0 uncaught exceptions).');
  } finally {
    try { if (ws) ws.close(); } catch (_e) {}
    try { chrome.kill('SIGKILL'); } catch (_e) {}
    srv.close();
  }
}

run().catch(err => {
  console.error('❌ Headless Chrome smoke test FAILED:', err.message);
  process.exit(1);
});
