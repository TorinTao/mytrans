/* 用无头 Chrome 渲染设置页截图（注入 chrome API 桩） */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');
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
          Object.assign(demo,obj);window.lastSavedSettings={...obj};
          if (cb) setTimeout(cb, 0);
          return Promise.resolve();
        }
      }
    },
    runtime: {
      sendMessage: (msg, cb) => {
        window.lastTestMessage = msg;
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
  if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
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
  ], { stdio: 'ignore', windowsHide: true });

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
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 2, mobile: false });
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/options.html' });
    await sleep(1200);

    const visiblePage = () => evalIn(page, '[...document.querySelectorAll("#form > section")].filter(s=>!s.hidden).map(s=>s.id)');
    assert.deepEqual(await visiblePage(), ['connection']);
    for (const id of ['sites','reading','intelligence','connection']) {
      await evalIn(page, `document.querySelector('.side-nav a[href="#${id}"]').click()`);
      assert.deepEqual(await visiblePage(), [id]);
      assert.equal(await evalIn(page, 'document.querySelector(".side-nav [aria-current=page]").hash'), '#'+id);
    }
    await evalIn(page, 'history.back()');await sleep(150);
    assert.deepEqual(await visiblePage(), ['intelligence']);
    await evalIn(page, 'history.forward()');await sleep(150);
    assert.deepEqual(await visiblePage(), ['connection']);
    // Drafts in hidden pages must survive navigation and be included in saving.
    await evalIn(page, `document.querySelector('.side-nav a[href="#sites"]').click();document.querySelector('#enhancedSites').value='arxiv.org\\nexample.org';document.querySelector('.side-nav a[href="#reading"]').click();document.querySelector('#targetLang').value='日语';document.querySelector('.side-nav a[href="#connection"]').click();document.querySelector('button[type=submit]').click()`);
    await sleep(100);
    assert.equal(await evalIn(page, 'window.lastSavedSettings.targetLang'), '日语');
    assert.deepEqual(await evalIn(page, 'window.lastSavedSettings.enhancedSites'), ['arxiv.org','example.org']);
    // Validation must bring an invalid input out of a hidden page/details panel.
    await evalIn(page, 'document.querySelector("#batchSize").value=31;document.querySelector("button[type=submit]").click()');
    assert.deepEqual(await visiblePage(), ['reading']);
    assert.equal(await evalIn(page, 'document.querySelector("#reading details").open'), true);
    await evalIn(page, `document.querySelector('#batchSize').value=12;document.querySelector('#reading details').open=false;document.querySelector('#baseUrl').value='invalid';document.querySelector('button[type=submit]').click()`);
    assert.deepEqual(await visiblePage(), ['connection']);
    assert.equal(await evalIn(page, 'document.activeElement.id'), 'baseUrl');
    await evalIn(page, `document.querySelector('#baseUrl').value='https://api.deepseek.com';document.querySelector('#targetLang').value='中文（简体）';document.querySelector('#msg').textContent='';document.querySelector('#msg').className=''`);

    const height = await evalIn(page, 'Math.ceil(document.body.getBoundingClientRect().height)');
    const vh = Math.min(5000, height);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: vh, deviceScaleFactor: 2, mobile: false });
    await sleep(400);
    const shot = await page.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: 1100, height: vh, scale: 1 }
    });
    fs.writeFileSync(path.join(__dirname, 'options-preview.png'), Buffer.from(shot.data, 'base64'));

    // 展开高级参数再截一张
    await evalIn(page, 'document.querySelector(".side-nav a[href=\\"#reading\\"]").click();document.querySelector("#reading details").open = true; "ok"');
    await sleep(400);
    const height2 = await evalIn(page, 'Math.ceil(document.body.getBoundingClientRect().height)');
    const vh2 = Math.min(5000, height2);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: vh2, deviceScaleFactor: 2, mobile: false });
    await sleep(400);
    const shot2 = await page.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: 1100, height: vh2, scale: 1 }
    });
    fs.writeFileSync(path.join(__dirname, 'options-preview-advanced.png'), Buffer.from(shot2.data, 'base64'));

    await page.send('Page.reload');await sleep(500);
    assert.deepEqual(await visiblePage(), ['reading'], 'Reload should retain the active section through its hash');
    await evalIn(page, 'location.hash="unknown-section"');await sleep(100);
    assert.deepEqual(await visiblePage(), ['connection']);

    // Also preview the responsive layout and exercise the existing form handlers.
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await evalIn(page, 'scrollTo(0, 0)');
    await sleep(200);
    const fits = await evalIn(page, 'document.documentElement.scrollWidth <= innerWidth');
    if (!fits) throw new Error('Settings overflow at 390px');
    const mobileShot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(__dirname, 'options-preview-mobile.png'), Buffer.from(mobileShot.data, 'base64'));
    await evalIn(page, 'document.querySelector("button[type=submit]").click()');
    await sleep(100);
    const saved = await evalIn(page, 'document.querySelector("#msg").classList.contains("ok")');
    if (!saved) throw new Error('Settings save did not succeed');
    await evalIn(page, 'document.querySelector("#btn-test").click()');
    await sleep(100);
    const connected = await evalIn(page, 'document.querySelector("#msg").classList.contains("ok")');
    if (!connected) throw new Error('Mock connection check did not succeed');
    await evalIn(page, `document.querySelector('#model').value='draft-model';document.querySelector('#model').dispatchEvent(new Event('input',{bubbles:true}));window.beforeTestSave=JSON.stringify(window.lastSavedSettings);document.querySelector('#btn-test').click()`);
    await sleep(100);
    assert.equal(await evalIn(page, 'window.lastTestMessage.model'), 'draft-model');
    assert.equal(await evalIn(page, 'JSON.stringify(window.lastSavedSettings)'), await evalIn(page, 'window.beforeTestSave'), 'Testing a connection must not save drafts');
    assert.equal(await evalIn(page, 'document.querySelector("#save-state").textContent'), '有未保存的更改');
    console.log('PASS settings pagination, active navigation, history/reload, cross-page drafts, hidden-field validation, mobile layout, save and mock connection.');
  } finally {
    if (page) {
      await page.send('Browser.close').catch(() => {});
      page.close();
    }
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    server.close();
    try { if (path.dirname(path.resolve(profile)) !== path.resolve(os.tmpdir()) || !path.basename(profile).startsWith('ctx-options-')) throw new Error('Unexpected profile path'); fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

main().catch((e) => { console.error('options 截图失败：', (e && e.message) || e); process.exit(1); });
