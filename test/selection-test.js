/* 划词翻译测试：
 * 选中文字 -> 出现「译」气泡 -> 点击后弹出译文卡片
 * 同时验证关闭划词时不出现气泡
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const debugPort = 9346;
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

async function selectParagraph(page) {
  await evalIn(
    page,
    `(() => {
      const p = document.getElementById('sel-target');
      const range = document.createRange();
      range.selectNodeContents(p);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      const rect = range.getBoundingClientRect();
      document.dispatchEvent(new MouseEvent('mouseup', {
        bubbles: true, cancelable: true,
        clientX: rect.right - 4, clientY: rect.bottom - 2
      }));
      return 'ok';
    })()`
  );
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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-sel-'));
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
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });

    // 1) 开启划词翻译
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/selection.html' });
    await sleep(900);
    await selectParagraph(page);
    await sleep(250);

    const btnExists = await evalIn(page, '!!document.querySelector(".ctx-sel-btn")');
    check('选中文字后出现「译」气泡', btnExists === true);

    // 点击气泡
    await evalIn(page, 'document.querySelector(".ctx-sel-btn").click(); "ok"');
    let transText = '';
    let cardInfo = '';
    for (let i = 0; i < 60; i += 1) {
      await sleep(120);
      cardInfo = await evalIn(
        page,
        `JSON.stringify({
          card: !!document.querySelector('.ctx-sel-card'),
          text: (document.querySelector('.ctx-sel-trans') || {}).textContent || '',
          loading: !!document.querySelector('.ctx-sel-trans.loading'),
          src: (document.querySelector('.ctx-sel-src') || {}).textContent || '',
          copy: !!document.querySelector('.ctx-sel-copy'),
          stats: window.__SEL_STATS__
        })`
      );
      const data = JSON.parse(cardInfo);
      transText = data.text;
      if (data.card && !data.loading && transText.indexOf('翻译中') < 0) break;
    }
    const card = JSON.parse(cardInfo);
    check('点击后弹出译文卡片', card.card === true, cardInfo);
    check('译文请求使用非 JSON 模式', card.stats.selectionRequests === 1 && card.stats.jsonModeFalse === 1, JSON.stringify(card.stats));
    check('快速模式划词不开启思考', card.stats.thinkingOn === 0, JSON.stringify(card.stats));
    check('卡片显示划词译文', /【划词】/.test(transText), transText.slice(0, 80));
    check('卡片包含原文摘要', card.src.length > 10, card.src.slice(0, 50));
    check('卡片带复制按钮', card.copy === true);

    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'selection-preview.png'), Buffer.from(shot.data, 'base64'));

    // 2) 关闭划词翻译
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/selection.html?off=1' });
    await sleep(900);
    await selectParagraph(page);
    await sleep(400);
    const btnOff = await evalIn(page, '!!document.querySelector(".ctx-sel-btn")');
    check('关闭划词后不出现气泡', btnOff === false);

    console.log('--- 划词卡片信息 ---');
    console.log(cardInfo);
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

main().catch((e) => { console.error('划词翻译测试失败：', (e && e.message) || e); process.exit(1); });
