/* 论文页布局测试：
 * - 只翻译可视区（应远少于整页 300 段）
 * - 默认覆盖原文模式：原文隐藏、译文显示
 * - 公式表格 / 论文表格 / td 单元格 / 代码块内不应出现译文
 * - 行内公式克隆回译文，标题译文、目录翻译正常
 * - 向下滚动后自动继续翻译
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const outPreview = path.join(__dirname, 'paper-preview.png');
const outPreviewScrolled = path.join(__dirname, 'paper-preview-scroll.png');
const debugPort = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const firstOrig = document.querySelector('.ctx-orig');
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
    pendingCount: q('.ctx-pending'),
    replaceClass: document.documentElement.classList.contains('ctx-replace'),
    mode: status ? status.mode : null,
    originHidden: firstOrig ? getComputedStyle(firstOrig).display === 'none' : false,
    inEquation: q('table.ltx_equation .ctx-trans') + q('.ltx_eqn_table .ctx-trans') + q('.ltx_equation .ctx-trans'),
    inTabular: q('table.ltx_tabular .ctx-trans') + q('.ltx_tabular .ctx-trans') + q('figure.ltx_table table .ctx-trans'),
    inTd: q('td .ctx-trans') + q('th .ctx-trans'),
    inCode: q('pre .ctx-trans') + q('code .ctx-trans'),
    firstTexts: Array.from(document.querySelectorAll('.ctx-trans')).slice(0, 4).map(n => n.textContent.slice(0, 90))
  });
})()`;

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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-paper-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + debugPort, 'about:blank'
  ], { stdio: 'ignore' });

  let page = null;
  const checks = [];
  const check = (name, cond, extra) => checks.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));

  try {
    await waitHttp('http://127.0.0.1:' + debugPort + '/json/version', 15000);
    const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    page = await cdp(pageTarget.webSocketDebuggerUrl);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 1600, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/paper-test.html' });

    // 等首次「可视区翻译」完成（mock 接口很快）
    let initial = null;
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await sleep(400);
      try {
        initial = JSON.parse(await evalIn(page, METRICS_EXPR));
      } catch (e) {
        continue;
      }
      if (initial.status && !initial.status.running && initial.translated > 0) break;
    }
    if (!initial || !initial.status) throw new Error('页面没有启动翻译');

    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPreview, Buffer.from(shot.data, 'base64'));

    const countBefore = initial.translated;
    const beforeStatus = initial.status;

    check('只翻了可视区（不是整页 300 段）', countBefore > 0 && countBefore < 40, 'translated=' + countBefore);
    check('还有未翻译段落', beforeStatus.pending > 0, 'pending=' + beforeStatus.pending);
    check('已开启滚动跟随', beforeStatus.following === true);
    check('默认覆盖原文模式', initial.replaceClass === true);
    check('原文被隐藏（覆盖模式生效）', initial.originHidden === true);
    check('翻译完成后无残留的翻译中动画', initial.pendingCount === 0, 'pending=' + initial.pendingCount);
    check('公式表格内没有译文', initial.inEquation === 0, 'inEquation=' + initial.inEquation);
    check('论文表格内没有译文', initial.inTabular === 0, 'inTabular=' + initial.inTabular);
    check('表格单元格内没有译文', initial.inTd === 0, 'inTd=' + initial.inTd);
    check('代码块内没有译文', initial.inCode === 0, 'inCode=' + initial.inCode);
    check('行内公式被克隆进译文', initial.mathClones > 0, 'mathClones=' + initial.mathClones);
    check('标题译文已翻译', initial.headings >= 2, 'headings=' + initial.headings);
    check('命中增强站点（语境 + 思考）', initial.mode === 'enhanced', 'mode=' + (initial.mode || '?'));
    check('图注被翻译', initial.captionTrans > 0, 'captionTrans=' + initial.captionTrans);

    // 正文/标题两种显示方式互不影响
    const modeMatrix = await evalIn(
      page,
      `(() => {
        const html = document.documentElement;
        const headOrig = document.querySelector('h2.ctx-orig-heading');
        const headTrans = headOrig ? headOrig.nextElementSibling : null;
        const bodyOrig = Array.from(document.querySelectorAll('p.ctx-orig'))[0];
        html.classList.remove('ctx-heading-replace');
        const a = {
          headOrigVisible: !!headOrig && getComputedStyle(headOrig).display !== 'none',
          headTransVisible: !!headTrans && getComputedStyle(headTrans).display !== 'none',
          bodyOrigHidden: !!bodyOrig && getComputedStyle(bodyOrig).display === 'none'
        };
        html.classList.add('ctx-heading-replace');
        html.classList.remove('ctx-replace');
        const b = {
          headOrigHidden: !!headOrig && getComputedStyle(headOrig).display === 'none',
          bodyOrigVisible: !!bodyOrig && getComputedStyle(bodyOrig).display !== 'none'
        };
        html.classList.add('ctx-replace');
        return JSON.stringify({ a, b });
      })()`
    );
    const modes = JSON.parse(modeMatrix);
    check(
      '标题双语 + 正文覆盖互不影响',
      modes.a.headOrigVisible && modes.a.headTransVisible && modes.a.bodyOrigHidden,
      modeMatrix
    );
    check(
      '标题覆盖 + 正文双语互不影响',
      modes.b.headOrigHidden && modes.b.bodyOrigVisible,
      modeMatrix
    );

    // 向下滚动两屏，检查跟随翻译
    await evalIn(page, 'window.scrollTo(0, window.innerHeight * 2.2); "ok"');
    await sleep(500);
    let scrolled = null;
    const scrollDeadline = Date.now() + 60000;
    while (Date.now() < scrollDeadline) {
      await sleep(400);
      try {
        scrolled = JSON.parse(await evalIn(page, METRICS_EXPR));
      } catch (e) {
        continue;
      }
      if (scrolled.status && !scrolled.status.running) break;
    }
    check('滚动后自动翻译了更多段落', scrolled.translated > countBefore, countBefore + ' -> ' + scrolled.translated);

    // 回到顶部并展开目录，检查目录条目翻译
    await evalIn(page, 'window.scrollTo(0, 0); "ok"');
    await sleep(600);
    await evalIn(
      page,
      'document.documentElement.setAttribute("data-toc-display","block"); window.dispatchEvent(new Event("scroll")); "ok"'
    );
    let toc = initial;
    const tocDeadline = Date.now() + 30000;
    while (Date.now() < tocDeadline) {
      await sleep(500);
      try {
        toc = JSON.parse(await evalIn(page, METRICS_EXPR));
      } catch (e) {
        continue;
      }
      if (toc.tocTrans > 0) break;
    }
    check('展开目录后目录条目被翻译', toc.tocTrans > 0, 'tocTrans=' + toc.tocTrans);
    check('目录条目在覆盖模式下直接显示译文', toc.tocReplaced === true);
    check(
      '标题译文与原标题字号一致',
      !!toc.headingPair && toc.headingPair.orig === toc.headingPair.trans,
      JSON.stringify(toc.headingPair)
    );

    const shot2 = await page.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPreviewScrolled, Buffer.from(shot2.data, 'base64'));

    console.log('=== 可视区首屏 ===');
    console.log('translated=' + countBefore + ', pending=' + beforeStatus.pending + ', following=' + beforeStatus.following);
    console.log('headings=' + initial.headings + ', mathClones=' + initial.mathClones + ', captionTrans=' + initial.captionTrans);
    console.log('replaceMode=' + initial.replaceClass + ', originHidden=' + initial.originHidden + ', pendingNow=' + initial.pendingCount);
    console.log('目录译文=' + toc.tocTrans);
    console.log('示例译文: ' + JSON.stringify(initial.firstTexts));
    console.log('');
    console.log('=== 滚动后 ===');
    console.log('translated=' + scrolled.translated + ', following=' + scrolled.status.following);
    console.log('');
    console.log(checks.join('\n'));
    console.log('');
    console.log('screenshots: ' + outPreview + ' / ' + outPreviewScrolled);

    const failed = checks.filter((c) => c.startsWith('FAIL')).length;
    if (failed) process.exitCode = 1;
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* ignore */ }
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

main().catch((e) => {
  console.error('论文页测试失败：', (e && e.message) || e);
  process.exit(1);
});
