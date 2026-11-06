/* 回归测试：在页面中部点击翻译时，顶部标题（屏幕外）也应被翻译/覆盖 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const outPng = path.join(__dirname, 'title-offscreen-preview.png');
const debugPort = 9345;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mime(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.svg')) return 'image/svg+xml';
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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-title-'));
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
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 1600, deviceScaleFactor: 1, mobile: false });
    // noauto=1：不自动开始，由测试手动在中部触发
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/enhanced.html?noauto=1' });

    for (let i = 0; i < 100; i += 1) {
      await sleep(200);
      const ready = await evalIn(page, 'typeof window.__ctxTranslate === "object" && !!window.__ctxTranslate.startTranslate');
      if (ready) break;
    }

    // 滚到页面中部（标题已在屏幕外）
    await evalIn(page, 'window.scrollTo(0, window.innerHeight * 4); "ok"');
    await sleep(600);
    const titleBefore = await evalIn(
      page,
      `(() => {
        const h = document.querySelector('h1');
        const r = h.getBoundingClientRect();
        return JSON.stringify({ top: Math.round(r.top), visible: r.bottom > 0 && r.top < innerHeight });
      })()`
    );

    // 在中部触发翻译
    await evalIn(page, 'window.__ctxTranslate.startTranslate({}).then(function(){ return "done"; })');
    await sleep(1500);

    const result = await evalIn(
      page,
      `(() => {
        const h = document.querySelector('h1');
        const tr = h ? h.nextElementSibling : null;
        return JSON.stringify({
          done: !!(h && h.dataset.ctxDone === '1'),
          origHidden: !!h && getComputedStyle(h).display === 'none',
          transExists: !!(tr && tr.classList && tr.classList.contains('ctx-trans')),
          headingReplaceClass: document.documentElement.classList.contains('ctx-heading-replace'),
          status: window.__ctxTranslate.getStatus()
        });
      })()`
    );
    const data = JSON.parse(result);

    // 滚回顶部截图
    await evalIn(page, 'window.scrollTo(0, 0); "ok"');
    await sleep(800);
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPng, Buffer.from(shot.data, 'base64'));

    const checks = [];
    const check = (name, cond, extra) => checks.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
    check('触发翻译时标题在屏幕外', JSON.parse(titleBefore).visible === false, titleBefore);
    check('屏幕外的标题仍被翻译', data.done === true, result);
    check('标题原文被覆盖隐藏', data.origHidden === true, result);
    check('标题译文节点存在', data.transExists === true, result);

    console.log('标题位置: ' + titleBefore);
    console.log('翻译后状态: ' + result);
    console.log('');
    console.log(checks.join('\n'));
    console.log('');
    console.log('截图: ' + outPng);
    if (checks.some((c) => c.startsWith('FAIL'))) process.exitCode = 1;
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

main().catch((e) => { console.error('测试失败：', (e && e.message) || e); process.exit(1); });
