/* 用无头 Chrome 渲染 popup 的各种状态截图（注入 chrome API 桩） */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const debugPort = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STUB = `
(() => {
  const q = new URLSearchParams(location.search);
  const stateName = q.get('state') || 'idle';
  const statuses = {
    idle: { ok: true, running: false, following: false, total: 0, done: 0, failed: 0, translated: 0, hidden: false, pending: 0 },
    running: { ok: true, running: true, following: false, total: 12, done: 4, failed: 0, translated: 4, hidden: false, pending: 180 },
    following: { ok: true, running: false, following: true, total: 12, done: 12, failed: 0, translated: 12, hidden: false, pending: 215 },
    done: { ok: true, running: false, following: false, total: 40, done: 40, failed: 0, translated: 40, hidden: false, pending: 0 },
    hidden: { ok: true, running: false, following: false, total: 40, done: 40, failed: 0, translated: 40, hidden: true, pending: 0 },
    'paper-idle': { ok: true, running: false, following: false, total: 0, done: 0, failed: 0, translated: 0, hidden: false, pending: 0 }
  };
  window.chrome = {
    runtime: { lastError: null, getURL: (p) => 'chrome-extension://test/' + p },
    tabs: {
      query: (info, cb) => { const tabUrl = stateName === 'pdf' ? 'https://arxiv.org/pdf/1706.03762' : stateName === 'unavailable' ? 'chrome://extensions/' : (stateName === 'idle' || stateName === 'paper-idle') && stateName === 'idle' ? 'https://example.com/article' : 'https://arxiv.org/html/2610.31303'; const tabs = [{ id: 1, url: tabUrl }]; if (cb) setTimeout(() => cb(tabs), 0); return Promise.resolve(tabs); },
      sendMessage: (tabId, msg, cb) => {
        if (stateName === 'unavailable') {
          window.chrome.runtime.lastError = { message: 'Could not establish connection.' };
          setTimeout(() => { cb(); window.chrome.runtime.lastError = null; }, 0);
          return;
        }
        if (msg.type === 'translate') window.__AUTO_STARTED__ = true;
        let st = statuses[stateName] || statuses.idle;
        if (stateName === 'paper-idle' && window.__AUTO_STARTED__) {
          st = { ok: true, running: true, following: false, total: 12, done: 3, failed: 0, translated: 3, hidden: false, pending: 180 };
        }
        setTimeout(() => cb(msg.type === 'getStatus' ? st : { ok: true }), 0);
      }
    },
    storage: {
      local: {
        set: (obj, cb) => { if (cb) setTimeout(cb, 0); return Promise.resolve(); },
        get: (defaults, cb) => setTimeout(() => cb(Object.assign({}, defaults, {
          apiKey: 'sk-demo',
          contextEnabled: false,
          thinkingMode: 'off',
          enhancedSites: ['arxiv.org'],
          settingsVersion: 2,
          display: 'replace',
          headingDisplay: 'follow',
          range: 'viewport',
          translateToc: true
        })), 0)
      }
    },
    scripting: { insertCSS: () => Promise.resolve(), executeScript: () => Promise.resolve() }
  };
})();
`;

function mime(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  if (file.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

function cdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let nextId = 0;
    ws.onopen = () =>
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = ++nextId;
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() { try { ws.close(); } catch (e) { /* ignore */ } }
      });
    ws.onerror = () => reject(new Error('CDP 连接失败'));
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      }
    };
  });
}

async function evalIn(page, expression) {
  const r = await page.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  return r && r.result ? r.result.value : undefined;
}

async function main() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const file = path.join(root, urlPath);
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': mime(file), 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-popup-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + debugPort, 'about:blank'
  ], { stdio: 'ignore' });

  let page = null;
  try {
    for (let i = 0; i < 60; i += 1) {
      try { await fetch('http://127.0.0.1:' + debugPort + '/json/version'); break; } catch (e) { await sleep(200); }
    }
    const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    page = await cdp(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: STUB });

    const states = ['idle', 'paper-idle', 'running', 'following', 'done', 'hidden', 'unavailable', 'pdf'];
    for (const state of states) {
      await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 460, deviceScaleFactor: 2, mobile: false });
      await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/popup.html?state=' + state });
      await sleep(1500);
      if (state === 'pdf') {
        const href = await evalIn(page, "document.querySelector('#open-pdf').href");
        if (!href.includes('pdf.html?src=') || !href.includes('1706.03762')) throw new Error('PDF reader link missing source');
      }
      const pageHeight = await evalIn(page, 'document.body.getBoundingClientRect().height');
      const ui = await evalIn(page, `({
        ready: !document.querySelector('#status-text').textContent.includes('正在读取'),
        toggle: !document.querySelector('#btn-toggle').hidden,
        retry: !document.querySelector('#btn-retranslate').hidden,
        actions: !document.querySelector('.actions').hidden
      })`);
      if (!ui.ready) throw new Error('Popup did not initialize: ' + state);
      if (state === 'idle' && (ui.toggle || ui.retry)) throw new Error('Idle shows unused actions');
      if (state === 'unavailable' && ui.actions) throw new Error('Unavailable page shows actions');
      if (['done', 'hidden'].includes(state) && (!ui.toggle || !ui.retry)) throw new Error('Translation actions missing');
      const fits = await evalIn(page, 'document.documentElement.scrollWidth <= innerWidth');
      if (!fits || pageHeight > 600) throw new Error('Popup exceeds viewport: ' + state);
      const height = Math.max(260, Math.min(900, Math.ceil(pageHeight)));
      await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height, deviceScaleFactor: 2, mobile: false });
      await sleep(350);
      const shot = await page.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width: 360, height, scale: 1 }
      });
      const out = path.join(__dirname, 'popup-' + state + '.png');
      fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
      console.log('saved', out);
    }
  } finally {
    if (page) {
      await page.send('Browser.close').catch(() => {});
      page.close();
    }
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    server.close();
    try { if (path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('ctx-popup-')) throw new Error('Unexpected profile path'); fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

main().catch((e) => { console.error('popup 截图失败：', (e && e.message) || e); process.exit(1); });
