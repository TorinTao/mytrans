/* 概念解释（中译中）回归测试：
 * 1) 翻译后自动生成 💡 浮标，且浮标在译文里、标题上不出现
 * 2) 点击浮标展开小卡片，显示术语、通俗解释、例子
 * 3) 关闭按钮 / 点空白 / Esc 都能关闭卡片
 * 4) clearExplain / explainTranslated 可清理与重新生成
 * 5) 关闭概念解释开关后不再请求解释、不生成浮标
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const debugPort = 9356;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mime(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-explain-'));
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

    // 1) 翻译后自动生成浮标
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/explain.html' });
    await sleep(700);
    const startResult = await evalIn(
      page,
      `window.__ctxTranslate.startTranslate({}).then(function (r) { return JSON.stringify({ result: r, status: window.__ctxTranslate.getStatus() }); })`
    );
    const started = JSON.parse(startResult);
    await waitFor(page, `document.querySelectorAll('.ctx-explain-badge').length > 0`, 8000);
    await sleep(300);

    const state = JSON.parse(await evalIn(
      page,
      `(() => {
        const badge = document.querySelector('.ctx-explain-badge');
        const host = badge && badge.closest('.ctx-trans');
        const heading = document.querySelector('h1');
        const headingHost = heading && heading.nextElementSibling;
        return JSON.stringify({
          stats: window.__EXPLAIN_STATS__,
          badges: document.querySelectorAll('.ctx-explain-badge').length,
          badgeInTranslation: !!host,
          badgeText: badge ? badge.textContent : '',
          headingBadges: headingHost && headingHost.classList.contains('ctx-trans') ? headingHost.querySelectorAll('.ctx-explain-badge').length : 0,
          translated: document.querySelectorAll('.ctx-trans').length,
          status: window.__ctxTranslate.getStatus()
        });
      })()`
    ));
    check('翻译后自动生成概念浮标', state.badges === 1 && state.badgeInTranslation === true, JSON.stringify(state));
    check('标题不会生成概念浮标', state.headingBadges === 0, JSON.stringify({ headingBadges: state.headingBadges }));
    check('确实请求了解释接口并识别出 2 个概念', state.stats.explain >= 1 && state.stats.concepts === 2, JSON.stringify(state.stats));
    check('翻译本身不受影响', started.result.ok === true && started.result.failed === 0 && state.translated === 4, JSON.stringify(started));

    // 2) 点击浮标打开卡片
    await evalIn(page, `document.querySelector('.ctx-explain-badge').click(); "opened"`);
    await sleep(120);
    const card = JSON.parse(await evalIn(
      page,
      `(() => {
        const card = document.querySelector('.ctx-explain-card');
        const items = card ? Array.from(card.querySelectorAll('.ctx-explain-item')) : [];
        const first = items[0];
        const body = (selector) => {
          const node = first && first.querySelector(selector);
          return node ? node.textContent : '';
        };
        return JSON.stringify({
          exists: !!card,
          items: items.length,
          title: card ? card.querySelector('.ctx-explain-title').textContent : '',
          sub: card ? card.querySelector('.ctx-explain-sub').textContent : '',
          terms: items.map((it) => it.querySelector('.ctx-explain-term-text').textContent),
          firstFull: first ? first.querySelector('.ctx-explain-full').textContent : '',
          labels: first ? Array.from(first.querySelectorAll('.ctx-explain-label')).map((el) => el.textContent) : [],
          firstShort: body('.ctx-explain-short'),
          firstAnalogy: body('.ctx-explain-analogy .ctx-explain-body'),
          firstRole: body('.ctx-explain-role .ctx-explain-body'),
          firstDetail: body('.ctx-explain-detail .ctx-explain-body'),
          firstMisconception: body('.ctx-explain-misconception .ctx-explain-body'),
          firstExample: body('.ctx-explain-example .ctx-explain-body'),
          simplify: first && first.querySelector('.ctx-explain-simplify') ? first.querySelector('.ctx-explain-simplify').textContent : '',
          foot: card ? card.querySelector('.ctx-explain-foot').textContent : ''
        });
      })()`
    ));
    check('点击浮标展开完整小卡片', card.exists === true && card.items === 2, JSON.stringify(card));
    check(
      '卡片按外行顺序给出全称、一句话、类比、论文角色、拆解、误区和例子',
      card.firstFull.includes('latent variable') &&
        card.terms.includes('潜变量') &&
        card.terms.includes('干预效果') &&
        card.labels.includes('打个比方') &&
        card.labels.includes('在这篇论文里') &&
        card.labels.includes('拆开说') &&
        card.labels.includes('容易误会') &&
        card.labels.includes('一个例子') &&
        card.firstAnalogy.length > 20 &&
        card.firstRole.length > 20 &&
        card.firstDetail.length > 100 &&
        card.firstMisconception.length > 20 &&
        card.firstExample.length > 20,
      JSON.stringify(card)
    );
    check('卡片说明面向完全没学过该领域的人', /没学过|零基础|门外汉/.test(card.sub), card.sub);
    check('卡片标注 AI 生成仅供参考', /仅供参考|仅辅助理解/.test(card.foot), card.foot);

    // 2.1) 还是不懂：让模型换一种更简单的讲法
    const simplifyButton = JSON.parse(await evalIn(
      page,
      `(() => {
        const button = document.querySelector('.ctx-explain-simplify');
        if (!button) return JSON.stringify({ exists: false });
        button.click();
        return JSON.stringify({ exists: true });
      })()`
    ));
    await waitFor(page, `document.querySelectorAll('.ctx-explain-simpler').length > 0`, 5000);
    await sleep(120);
    const simplified = JSON.parse(await evalIn(
      page,
      `(() => {
        const card = document.querySelector('.ctx-explain-card');
        const box = card ? card.querySelector('.ctx-explain-simpler') : null;
        return JSON.stringify({
          exists: !!box,
          label: box ? box.querySelector('.ctx-explain-simpler-label').textContent : '',
          text: box ? box.textContent : '',
          simplifyCalls: window.__EXPLAIN_STATS__.simplify,
          buttonGone: box ? !box.closest('.ctx-explain-item').querySelector('.ctx-explain-simplify') : false
        });
      })()`
    ));
    check(
      '点「再简单点」会请求一版更通俗的讲解',
      simplifyButton.exists === true && simplified.exists === true && simplified.simplifyCalls === 1,
      JSON.stringify(simplified)
    );
    check(
      '更简单的讲解换了类比并展示在卡片里',
      simplified.label === '换个更简单的说法' && simplified.text.includes('体重和食欲') && simplified.text.includes('出勤率'),
      JSON.stringify(simplified)
    );
    check('换完说法后按钮收起', simplified.buttonGone === true, JSON.stringify({ buttonGone: simplified.buttonGone }));

    await evalIn(page, `document.querySelector('.ctx-explain-close').click(); "closed"`);
    await sleep(80);
    const afterClose = await evalIn(page, `document.querySelectorAll('.ctx-explain-card').length`);
    check('关闭按钮能关闭卡片', afterClose === 0, 'cards=' + afterClose);

    // 3) 点空白关闭
    await evalIn(page, `document.querySelector('.ctx-explain-badge').click(); "opened"`);
    await sleep(80);
    await evalIn(page, `document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); "outside"`);
    await sleep(80);
    const afterOutside = await evalIn(page, `document.querySelectorAll('.ctx-explain-card').length`);
    check('点击空白处能关闭卡片', afterOutside === 0, 'cards=' + afterOutside);

    // 4) Esc 关闭
    await evalIn(page, `document.querySelector('.ctx-explain-badge').click(); "opened"`);
    await sleep(80);
    await evalIn(page, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); "esc"`);
    await sleep(80);
    const afterEsc = await evalIn(page, `document.querySelectorAll('.ctx-explain-card').length`);
    check('按 Esc 能关闭卡片', afterEsc === 0, 'cards=' + afterEsc);

    // 5) 清理与手动重新生成
    const cleared = await evalIn(
      page,
      `(() => {
        window.__ctxTranslate.clearExplain();
        return document.querySelectorAll('.ctx-explain-badge').length;
      })()`
    );
    check('clearExplain 能移除所有浮标', cleared === 0, 'badges=' + cleared);

    const beforeManual = JSON.parse(await evalIn(page, `JSON.stringify(window.__EXPLAIN_STATS__)`));
    await evalIn(page, `JSON.stringify(window.__ctxTranslate.explainTranslated())`);
    await waitFor(page, `document.querySelectorAll('.ctx-explain-badge').length > 0`, 8000);
    await sleep(200);
    const manual = JSON.parse(await evalIn(page, `JSON.stringify({ stats: window.__EXPLAIN_STATS__, badges: document.querySelectorAll('.ctx-explain-badge').length })`));
    check('关闭后可手动重新生成解释', manual.badges === 1 && manual.stats.explain > beforeManual.explain, JSON.stringify(manual));

    // 6) 关闭概念解释开关
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/explain.html?off=1' });
    await sleep(700);
    await evalIn(
      page,
      `window.__ctxTranslate.startTranslate({}).then(function (r) { return JSON.stringify(r); })`
    );
    await sleep(600);
    const off = JSON.parse(await evalIn(
      page,
      `(() => {
        const badge = document.querySelector('.ctx-explain-badge');
        return JSON.stringify({
          badges: document.querySelectorAll('.ctx-explain-badge').length,
          explainCalls: window.__EXPLAIN_STATS__.explain,
          translated: document.querySelectorAll('.ctx-trans').length
        });
      })()`
    ));
    check('关闭开关后不生成浮标、不请求解释', off.badges === 0 && off.explainCalls === 0 && off.translated === 4, JSON.stringify(off));

    console.log(checks.join('\n'));
    if (checks.some((c) => c.startsWith('FAIL'))) process.exitCode = 1;
  } finally {
    if (page) page.close();
    try { execFileSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) {}
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  }
}

main().catch((e) => { console.error('概念解释测试失败：', (e && e.message) || e); process.exit(1); });
