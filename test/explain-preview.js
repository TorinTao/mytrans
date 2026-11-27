/* 生成 README 用的「概念解释」截图（真实 content.css + 模拟接口） */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const outFile = path.join(root, 'docs', 'screenshots', 'explain.png');
const debugPort = 9357;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
        close() { try { ws.close(); } catch (e) {} }
      });
    ws.onerror = () => reject(new Error('CDP connect failed'));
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
  if (r && r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r && r.result ? r.result.value : undefined;
}

async function waitFor(page, expression, timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evalIn(page, expression)) return true;
    await sleep(120);
  }
  return false;
}

async function main() {
  const server = http.createServer((req, res) => {
    const file = path.join(root, decodeURIComponent((req.url || '/').split('?')[0]));
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': mime(file), 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-explain-shot-'));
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
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/explain.html' });
    await sleep(700);
    await evalIn(page, `window.__ctxTranslate.startTranslate({}).then(function (r) { return JSON.stringify(r); })`);
    await waitFor(page, `document.querySelectorAll('.ctx-explain-badge').length > 0`, 8000);
    await sleep(250);
    await evalIn(page, `document.querySelector('.ctx-explain-badge').click(); "opened"`);
    await sleep(250);
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outFile, Buffer.from(shot.data, 'base64'));
    console.log('saved', outFile, fs.statSync(outFile).size, 'bytes');
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

main().catch((e) => { console.error('FAILED:', (e && e.message) || e); process.exit(1); });
