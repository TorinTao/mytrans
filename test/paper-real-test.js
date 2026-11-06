/* 论文页真实接口测试：
 * 用真实 DeepSeek 接口翻译可视区，验证：
 * - 公式占位符被模型保留、渲染时还原成 MathML
 * - 公式表格/论文表格/代码块内没有译文
 * - 滚动后继续翻译
 * 需要工作区根目录 .test-key.txt 里放 DeepSeek Key
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const keyFile = path.resolve(root, '.test-key.txt');
const outPreview = path.join(__dirname, 'paper-real-preview.png');
const outTocPreview = path.join(__dirname, 'paper-real-toc-preview.png');
const outJson = path.join(__dirname, 'paper-real-result.json');
const debugPort = 9338;
const MODEL = 'deepseek-flash';
const API = 'https://api.deepseek.com/chat/completions';
const PRICE = { input: 0.3, output: 1.2 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readKey() {
  if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY.trim();
  if (!fs.existsSync(keyFile)) throw new Error('找不到 .test-key.txt');
  const lines = fs.readFileSync(keyFile, 'utf8').split(/\r?\n/).map((s) => s.trim());
  const key = lines.find((l) => /^sk-[A-Za-z0-9_-]{16,}$/.test(l));
  if (!key) throw new Error('没有在 .test-key.txt 里找到 sk- 开头的 Key');
  return key;
}

const apiKey = readKey();
const calls = [];

async function callDeepSeek(messages, opts = {}) {
  const thinkingOn = opts.thinking === 'on';
  const body = {
    model: MODEL,
    messages,
    stream: false,
    max_tokens: Math.max(32, Number(opts.maxTokens) || 4096),
    temperature: opts.temperature === undefined ? 0.3 : opts.temperature,
    thinking: { type: thinkingOn ? 'enabled' : 'disabled' }
  };
  if (thinkingOn) body.reasoning_effort = 'high';
  if (opts.jsonMode !== false) body.response_format = { type: 'json_object' };

  const started = Date.now();
  let status = 0;
  let data = null;
  let errorText = '';
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180000)
    });
    status = res.status;
    const raw = await res.text();
    try { data = JSON.parse(raw); } catch (e) { errorText = raw.slice(0, 300); }
  } catch (e) {
    errorText = String((e && e.message) || e);
  }
  const usage = (data && data.usage) || null;
  calls.push({ status, ms: Date.now() - started, usage, thinking: thinkingOn });
  if (status < 200 || status >= 300) {
    const detail = (data && data.error && (data.error.message || data.error.code)) || errorText || ('HTTP ' + status);
    return { ok: false, error: detail };
  }
  const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) return { ok: false, error: '模型返回内容为空' };
  return { ok: true, content };
}

function mime(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

async function waitHttp(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if ((await fetch(url)).ok) return; } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('等待超时：' + url);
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
  if (r && r.exceptionDetails) throw new Error('页面脚本异常');
  return r && r.result ? r.result.value : undefined;
}

const METRICS_EXPR = `(() => {
  const q = (sel) => document.querySelectorAll(sel).length;
  const status = window.__ctxTranslate ? window.__ctxTranslate.getStatus() : null;
  const texts = Array.from(document.querySelectorAll('.ctx-trans')).slice(0, 8).map(n => n.textContent.slice(0, 200));
  return JSON.stringify({
    status: status,
    translated: q('.ctx-trans'),
    headings: q('.ctx-trans-heading'),
    captionTrans: q('figcaption.ctx-trans'),
    mathClones: q('.ctx-trans math'),
    tocTrans: q('.ctx-trans-toc'),
    tocReplaced: (() => {
      const t = document.querySelector('.ctx-trans-toc');
      if (!t) return false;
      const a = t.closest('a');
      const o = a ? a.querySelector('.ctx-orig') : null;
      return !!(o && getComputedStyle(o).display === 'none');
    })(),
    headingPair: (() => {
      const orig = document.querySelector('h1.ctx-orig, h2.ctx-orig, h3.ctx-orig');
      if (!orig) return null;
      const tr = orig.nextElementSibling;
      if (!tr || !tr.classList.contains('ctx-trans')) return null;
      return { orig: getComputedStyle(orig).fontSize, trans: getComputedStyle(tr).fontSize };
    })(),
    rawTokens: document.body.innerText.indexOf('⟦MATH') >= 0,
    inEquation: q('table.ltx_equation .ctx-trans') + q('.ltx_eqn_table .ctx-trans') + q('.ltx_equation .ctx-trans'),
    inTabular: q('table.ltx_tabular .ctx-trans') + q('.ltx_tabular .ctx-trans') + q('figure.ltx_table table .ctx-trans'),
    inTd: q('td .ctx-trans') + q('th .ctx-trans'),
    inCode: q('pre .ctx-trans') + q('code .ctx-trans'),
    texts: texts
  });
})()`;

async function main() {
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/chat') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', async () => {
        try {
          const msg = JSON.parse(raw);
          const result = await callDeepSeek(msg.messages || [], msg);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result));
        } catch (e) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e) }));
        }
      });
      return;
    }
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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-paper-real-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + debugPort, 'about:blank'
  ], { stdio: 'ignore' });

  let page = null;
  try {
    await waitHttp('http://127.0.0.1:' + debugPort + '/json/version', 15000);
    const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    page = await cdp(pageTarget.webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 1600, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/paper-real-test.html' });

    let initial = null;
    const deadline = Date.now() + 240000;
    while (Date.now() < deadline) {
      await sleep(600);
      try {
        initial = JSON.parse(await evalIn(page, METRICS_EXPR));
      } catch (e) {
        continue;
      }
      if (initial.status && !initial.status.running && initial.translated > 0) break;
    }
    if (!initial || !initial.status) throw new Error('页面没有启动翻译');
    if (initial.translated === 0) {
      const errs = calls.filter((c) => c.status !== 200).map((c) => c.status);
      throw new Error('没有翻译结果，接口状态: ' + JSON.stringify(errs) + '，调用次数 ' + calls.length);
    }

    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPreview, Buffer.from(shot.data, 'base64'));

    const countBefore = initial.translated;
    const before = initial.status;

    // 滚动触发跟随
    await evalIn(page, 'window.scrollTo(0, window.innerHeight * 2.2); "ok"');
    await sleep(500);
    let scrolled = initial;
    const scrollDeadline = Date.now() + 240000;
    while (Date.now() < scrollDeadline) {
      await sleep(600);
      try {
        scrolled = JSON.parse(await evalIn(page, METRICS_EXPR));
      } catch (e) {
        continue;
      }
      if (scrolled.status && !scrolled.status.running && scrolled.translated > countBefore) break;
    }

    // 回到顶部、展开目录，检查目录直接覆盖
    await evalIn(page, 'window.scrollTo(0, 0); "ok"');
    await sleep(600);
    await evalIn(
      page,
      'document.documentElement.setAttribute("data-toc-display","block"); window.dispatchEvent(new Event("scroll")); "ok"'
    );
    let toc = scrolled;
    const tocDeadline = Date.now() + 300000;
    while (Date.now() < tocDeadline) {
      await sleep(700);
      try {
        toc = JSON.parse(await evalIn(page, METRICS_EXPR));
      } catch (e) {
        continue;
      }
      if (toc.tocTrans > 0 && toc.status && !toc.status.running) break;
      // 如果上一次跟随翻译还在跑，TOC 展开事件会被吞掉；空闲时再补一次触发
      if (toc.status && !toc.status.running) {
        await evalIn(page, 'window.dispatchEvent(new Event("scroll")); "ok"');
      }
    }
    const shotToc = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outTocPreview, Buffer.from(shotToc.data, 'base64'));

    const tocDiag = await evalIn(
      page,
      `JSON.stringify({
        navDisplay: (() => { const n = document.querySelector('.ltx_page_navbar'); return n ? getComputedStyle(n).display : 'none'; })(),
        firstToc: (() => { const li = document.querySelector('.ltx_TOC li'); if (!li) return null; const r = li.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height) }; })(),
        status: window.__ctxTranslate.getStatus(),
        extractToc: window.__ctxTranslate.extractBlocks().filter(b => b.toc).length
      })`
    );
    console.log('TOC 诊断: ' + tocDiag);

    const usageTotals = calls.reduce(
      (acc, c) => {
        if (c.usage) {
          acc.input += c.usage.prompt_tokens || 0;
          acc.output += c.usage.completion_tokens || 0;
        }
        return acc;
      },
      { input: 0, output: 0 }
    );
    const cost = (usageTotals.input / 1e6) * PRICE.input + (usageTotals.output / 1e6) * PRICE.output;

    const checks = [];
    const check = (name, cond, extra) => checks.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
    check('只翻了可视区（不是整页）', countBefore > 0 && countBefore < 40, 'translated=' + countBefore);
    check('公式表格内没有译文', initial.inEquation === 0, 'inEquation=' + initial.inEquation);
    check('论文表格内没有译文', initial.inTabular === 0, 'inTabular=' + initial.inTabular);
    check('表格单元格内没有译文', initial.inTd === 0, 'inTd=' + initial.inTd);
    check('代码块内没有译文', initial.inCode === 0, 'inCode=' + initial.inCode);
    check('模型保留了公式占位符（译文无残留 ⟦MATH⟧）', initial.rawTokens === false || initial.rawTokens === undefined, String(initial.rawTokens));
    check('公式被还原成 MathML', initial.mathClones > 0, 'mathClones=' + initial.mathClones);
    check('标题译文已翻译', initial.headings >= 2, 'headings=' + initial.headings);
    check('滚动后继续翻译', scrolled.translated > countBefore, countBefore + ' -> ' + scrolled.translated);
    check('目录条目被翻译', toc.tocTrans > 0, 'tocTrans=' + toc.tocTrans);
    check('目录条目在覆盖模式下直接显示译文', toc.tocReplaced === true);
    check(
      '标题译文与原标题字号一致',
      !!toc.headingPair && toc.headingPair.orig === toc.headingPair.trans,
      JSON.stringify(toc.headingPair)
    );

    const result = {
      generatedAt: new Date().toISOString(),
      model: MODEL,
      initial: { translated: countBefore, pending: before.pending, following: before.following, mathClones: initial.mathClones },
      scrolled: { translated: scrolled.translated, following: scrolled.status.following },
      toc: { translated: toc.tocTrans, replaced: toc.tocReplaced, headingPair: toc.headingPair },
      usageTotals,
      costUsdPeak: Number(cost.toFixed(6)),
      calls,
      translations: initial.texts
    };
    fs.writeFileSync(outJson, JSON.stringify(result, null, 2), 'utf8');

    console.log('=== 论文页真实接口测试 ===');
    console.log('首屏 translated=' + countBefore + ', pending=' + before.pending + ', mathClones=' + initial.mathClones);
    console.log('滚动后 translated=' + scrolled.translated + '，目录译文=' + toc.tocTrans + '（直接覆盖=' + toc.tocReplaced + '）');
    console.log('调用 ' + calls.length + ' 次（思考模式 ' + calls.filter(c => c.thinking).length + ' 次），输入 ' + usageTotals.input + ' tokens，输出 ' + usageTotals.output + ' tokens，约 $' + cost.toFixed(4));
    console.log('');
    console.log('译文示例：');
    (initial.texts || []).forEach((t, i) => console.log((i + 1) + '. ' + t));
    console.log('');
    console.log(checks.join('\n'));
    console.log('');
    console.log('截图: ' + outPreview + ' / ' + outTocPreview);
    console.log('结果: ' + outJson);

    if (checks.some((c) => c.startsWith('FAIL'))) process.exitCode = 1;
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }

  if (!process.exitCode) {
    try { fs.unlinkSync(keyFile); console.log('\n已删除 .test-key.txt'); } catch (e) { /* ignore */ }
  }
}

main().catch((e) => {
  console.error('论文页真实测试失败：', (e && e.message) || e);
  process.exit(1);
});
