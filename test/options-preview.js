/* 用无头 Chrome 渲染设置页截图（注入 chrome API 桩） */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const debugPort = 9342;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STUB = `
(() => {
  const demo = {
    apiKey: 'demo-key-please-replace',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    targetLang: '中文（简体）',
    contextEnabled: false,
    thinkingMode: 'off',
    enhancedSites: ['arxiv.org', 'nature.com'],
    settingsVersion: 2,
    batchSize: 12,
    concurrency: 2,
    maxBlocks: 300,
    maxCharsPerBatch: 3500,
    jsonMode: true,
    range: 'viewport',
    follow: true,
    translateTables: false,
    translateToc: true,
    display: 'replace',
    headingDisplay: 'follow',
    animation: true
  };
  window.chrome = {
    storage: {
      local: {
        get: (defaults, cb) => {
          const data = Object.assign({}, defaults, demo);
          if (cb) setTimeout(() => cb(data), 0);
          return Promise.resolve(data);
        },
        set: (obj, cb) => {
          if (cb) setTimeout(cb, 0);
          return Promise.resolve();
        }
      }
    },
    runtime: {
      sendMessage: (msg, cb) => {
        const resp = { ok: true, latency: 128, content: '可用' };
        if (cb) setTimeout(() => cb(resp), 0);
        return Promise.resolve(resp);
      }
    }
  };
})();
`;

function mime(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-options-'));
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
    await page.send('Emulation.setDeviceMetricsOverride', { width: 760, height: 900, deviceScaleFactor: 2, mobile: false });
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/options.html' });
    await sleep(1200);

    const height = await evalIn(page, 'Math.ceil(document.body.getBoundingClientRect().height)');
    const vh = Math.min(2600, height);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 760, height: vh, deviceScaleFactor: 2, mobile: false });
    await sleep(400);
    const shot = await page.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: 760, height: vh, scale: 1 }
    });
    fs.writeFileSync(path.join(__dirname, 'options-preview.png'), Buffer.from(shot.data, 'base64'));

    // 展开高级参数再截一张
    await evalIn(page, 'document.querySelector("details").open = true; "ok"');
    await sleep(400);
    const height2 = await evalIn(page, 'Math.ceil(document.body.getBoundingClientRect().height)');
    const vh2 = Math.min(2600, height2);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 760, height: vh2, deviceScaleFactor: 2, mobile: false });
    await sleep(400);
    const shot2 = await page.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: 760, height: vh2, scale: 1 }
    });
    fs.writeFileSync(path.join(__dirname, 'options-preview-advanced.png'), Buffer.from(shot2.data, 'base64'));

    console.log('saved options-preview.png / options-preview-advanced.png');
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

main().catch((e) => { console.error('options 截图失败：', (e && e.message) || e); process.exit(1); });
