/* 回归测试：
 * 1) 首轮翻译期间滚动，结束后应立即补翻当前可见段落（不能留空白）
 * 2) 跟随翻译过程中再次滚动，结束后应继续补翻（followAgain）
 * 3) 批次失败时自动对半拆分重试，不能让整批正文丢失
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const debugPort = 9352;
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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-follow-'));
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
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 500, deviceScaleFactor: 1, mobile: false });

    // 1) 首轮翻译期间滚动
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/follow.html?slow=1' });
    await sleep(800);
    await evalIn(
      page,
      `window.__startPromise = window.__ctxTranslate.startTranslate({}).then(function (r) { return r; });
       setTimeout(function () {
         Array.from(document.querySelectorAll('p'))
           .filter(function (p) { return !p.classList.contains('ctx-trans'); })
           .find(function (p) { return p.textContent.indexOf('Paragraph 15.') === 0; })
           .scrollIntoView({ block: 'start' });
       }, 150);
       "started"`
    );
    await evalIn(page, 'window.__startPromise.then(function (r) { window.__startResult = r; return r; })');
    await waitFor(page, 'window.__startResult !== undefined', 15000);
    const afterFirst = await evalIn(
      page,
      `(() => {
        const ps = Array.from(document.querySelectorAll('p')).filter(function (p) { return !p.classList.contains('ctx-trans'); });
        const p10 = ps.find(function (p) { return p.textContent.indexOf('Paragraph 15.') === 0; });
        const trans = p10.nextElementSibling;
        return JSON.stringify({
          result: window.__startResult,
          status: window.__ctxTranslate.getStatus(),
          p10done: p10.dataset.ctxDone === '1',
          p10trans: !!trans && trans.classList.contains('ctx-trans'),
          stats: window.__FOLLOW_STATS__,
          scrollY: Math.round(window.scrollY)
        });
      })()`
    );
    const first = JSON.parse(afterFirst);
    check('首轮翻译期间滚动，结束后立即补翻可见段落', first.p10done === true && first.p10trans === true, afterFirst);
    check('首轮翻译无失败', first.status.failed === 0, JSON.stringify(first.status));

    // 2) 跟随翻译过程中再次滚动
    await evalIn(page, `Array.from(document.querySelectorAll('p')).filter(function (p) { return !p.classList.contains('ctx-trans'); }).find(function (p) { return p.textContent.indexOf('Paragraph 13.') === 0; }).scrollIntoView({ block: 'start' }); "ok"`);
    await sleep(120);
    await evalIn(page, `Array.from(document.querySelectorAll('p')).filter(function (p) { return !p.classList.contains('ctx-trans'); }).find(function (p) { return p.textContent.indexOf('Paragraph 17.') === 0; }).scrollIntoView({ block: 'start' }); "ok"`);
    await waitFor(page, 'window.__ctxTranslate.getStatus().running === false', 15000);
    await sleep(1200);
    const afterSecond = await evalIn(
      page,
      `(() => {
        const ps = Array.from(document.querySelectorAll('p')).filter(function (p) { return !p.classList.contains('ctx-trans'); });
        const p13 = ps.find(function (p) { return p.textContent.indexOf('Paragraph 13.') === 0; });
        const p17 = ps.find(function (p) { return p.textContent.indexOf('Paragraph 17.') === 0; });
        return JSON.stringify({
          status: window.__ctxTranslate.getStatus(),
          p13done: p13 && p13.dataset.ctxDone === '1',
          p17done: p17 && p17.dataset.ctxDone === '1',
          stats: window.__FOLLOW_STATS__
        });
      })()`
    );
    const second = JSON.parse(afterSecond);
    check('跟随翻译中再次滚动也能补翻', second.p17done === true, afterSecond);
    check('补翻后无失败', second.status.failed === 0, JSON.stringify(second.status));

    // 3) 批次失败自动拆分重试
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/follow.html?fail=1' });
    await sleep(800);
    const failResult = await evalIn(
      page,
      `window.__ctxTranslate.startTranslate({}).then(function (r) { return JSON.stringify({ result: r, status: window.__ctxTranslate.getStatus(), stats: window.__FOLLOW_STATS__ }); })`
    );
    const failed = JSON.parse(failResult);
    check('批次失败后自动拆分重试成功', failed.status.failed === 0 && failed.result.done > 0, failResult);
    check('确实触发了 mock 失败', failed.stats.failures >= 2, JSON.stringify(failed.stats));

    console.log(checks.join('\n'));
    if (checks.some((c) => c.startsWith('FAIL'))) process.exitCode = 1;
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

main().catch((e) => { console.error('跟随翻译测试失败：', (e && e.message) || e); process.exit(1); });
