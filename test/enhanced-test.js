/* 增强站点测试：
 * ?enhanced=1 时 127.0.0.1 在增强列表里 => 语境分析 + 思考模式
 * ?enhanced=0 时不在列表里 => 默认快速翻译（不语境、不思考）
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const debugPort = 9343;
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

async function waitReport(page) {
  for (let i = 0; i < 100; i += 1) {
    await sleep(150);
    const text = await evalIn(page, 'document.getElementById("report").textContent');
    if (text && text !== 'pending') {
      try { return JSON.parse(text); } catch (e) { /* retry */ }
    }
  }
  throw new Error('页面没有产出测试报告');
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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-enh-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + debugPort, 'about:blank'
  ], { stdio: 'ignore' });

  let page = null;
  const checks = [];
  const check = (name, cond, extra) => checks.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));

  try {
    for (let i = 0; i < 60; i += 1) {
      try { await fetch('http://127.0.0.1:' + debugPort + '/json/version'); break; } catch (e) { await sleep(200); }
    }
    const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    page = await cdp(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 900, deviceScaleFactor: 1, mobile: false });

    // 1) 命中增强站点
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/enhanced.html?enhanced=1' });
    const enh = await waitReport(page);
    check('增强站点被识别', enh.status.mode === 'enhanced', 'mode=' + enh.status.mode);
    check('增强站点执行语境分析', enh.stats.context === 1, 'context=' + enh.stats.context);
    check('增强站点开启思考模式', enh.stats.thinkingOn === enh.stats.chat && enh.stats.chat > 0, 'thinking=' + enh.stats.thinkingOn + '/' + enh.stats.chat);
    check('增强站点完成翻译', enh.status.translated >= 3 && enh.nodes >= 3, 'translated=' + enh.status.translated + ' nodes=' + enh.nodes);

    // 2) 未命中增强站点 => 默认快速
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/enhanced.html?enhanced=0' });
    const fast = await waitReport(page);
    check('普通站点默认快速翻译', fast.status.mode === 'fast', 'mode=' + fast.status.mode);
    check('快速模式不做语境分析', fast.stats.context === 0, 'context=' + fast.stats.context);
    check('快速模式不开启思考', fast.stats.thinkingOn === 0, 'thinking=' + fast.stats.thinkingOn);
    check('快速模式完成翻译', fast.status.translated >= 3 && fast.nodes >= 3, 'translated=' + fast.status.translated + ' nodes=' + fast.nodes);

    // 3) 快捷键覆盖：精确 = 强制语境 + 思考；快速 = 强制不语境不思考
    const preciseRaw = await evalIn(
      page,
      'window.__ctxTranslate.startTranslate({ mode: "precise", force: true }).then(function () { return JSON.stringify({ status: window.__ctxTranslate.getStatus(), stats: window.__ENH_STATS__ }); })'
    );
    const precise = JSON.parse(preciseRaw);
    check(
      '精确模式强制语境 + 思考',
      precise.status.mode === 'enhanced' && precise.stats.context === 1 && precise.stats.thinkingOn > 0,
      preciseRaw
    );

    const fastRaw = await evalIn(
      page,
      'window.__ctxTranslate.startTranslate({ mode: "fast", force: true }).then(function () { return JSON.stringify({ status: window.__ctxTranslate.getStatus(), stats: window.__ENH_STATS__ }); })'
    );
    const fastMode = JSON.parse(fastRaw);
    check(
      '快速模式强制关闭语境 + 思考',
      fastMode.status.mode === 'fast' && fastMode.stats.context === 1 && fastMode.stats.thinkingOn === precise.stats.thinkingOn,
      fastRaw
    );

    console.log('=== 增强站点 ===');
    console.log(JSON.stringify(enh, null, 2));
    console.log('');
    console.log('=== 普通站点（快速） ===');
    console.log(JSON.stringify(fast, null, 2));
    console.log('');
    console.log(checks.join('\n'));

    if (checks.some((c) => c.startsWith('FAIL'))) process.exitCode = 1;
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

main().catch((e) => { console.error('增强站点测试失败：', (e && e.message) || e); process.exit(1); });
