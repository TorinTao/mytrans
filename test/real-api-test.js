/* 真实 API 全流程测试
 * 1) 读取 .test-key.txt 里的 DeepSeek Key（不打印、不落盘）
 * 2) 本地代理把页面发出的 chat 请求转发到 api.deepseek.com
 * 3) 无头 Chrome 打开 harness-real.html，跑真实的语境分析 + 15 段翻译
 * 4) 收集译文、上下文字典、token 用量、耗时、费用估算，保存截图
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(__dirname, '..');
const keyFile = path.resolve(root, '.test-key.txt');
const outJson = path.join(__dirname, 'real-result.json');
const outPng = path.join(__dirname, 'real-preview.png');
const debugPort = 9336;
const MODEL = 'deepseek-flash';
const API = 'https://api.deepseek.com/chat/completions';
const PRICE = { input: 0.3, output: 1.2 }; // USD / 1M tokens, 峰值价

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
let contextText = '';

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
  calls.push({ status, ms: Date.now() - started, usage, error: status === 0 ? errorText : undefined });

  if (status < 200 || status >= 300) {
    const detail =
      (data && data.error && (data.error.message || data.error.code)) || errorText || ('HTTP ' + status);
    return { ok: false, error: detail };
  }
  const content =
    data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) return { ok: false, error: '模型返回内容为空' };
  const reasoning = data.choices[0].message.reasoning_content;
  if (reasoning && !contextText) contextText = '';
  return { ok: true, content };
}

function mime(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.css')) return 'text/css; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.png')) return 'image/png';
  return 'text/plain; charset=utf-8';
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

async function waitHttp(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if ((await fetch(url)).ok) return; } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('等待超时：' + url);
}

async function collect(page) {
  const report = await evalIn(page, 'document.getElementById("report").textContent');
  const debug = await evalIn(page, 'document.getElementById("debug").textContent');
  const translations = await evalIn(
    page,
    'Array.from(document.querySelectorAll(".ctx-trans")).map(function(n){return n.textContent;})'
  );
  const context = await evalIn(page, 'JSON.stringify(window.__ctxTranslate ? window.__ctxTranslate.getContext() : null)');
  const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(outPng, Buffer.from(shot.data, 'base64'));
  return { report, debug, translations, context, screenshot: outPng };
}

async function main() {
  const startedAt = Date.now();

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

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-real-'));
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
    await page.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/test/harness-real.html' });

    let report = 'pending';
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      await sleep(500);
      report = (await evalIn(page, 'document.getElementById("report").textContent')) || '';
      if (/translated=\d+/.test(report)) break;
    }
    const result = await collect(page);
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);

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
    const costPeak = (usageTotals.input / 1e6) * PRICE.input + (usageTotals.output / 1e6) * PRICE.output;

    const payload = {
      generatedAt: new Date().toISOString(),
      model: MODEL,
      elapsedSeconds: Number(elapsed),
      report: result.report,
      context: result.debug,
      translations: result.translations,
      calls,
      usageTotals,
      costUsdPeak: Number(costPeak.toFixed(6)),
      screenshot: 'test/real-preview.png'
    };
    fs.writeFileSync(outJson, JSON.stringify(payload, null, 2), 'utf8');

    console.log('=== 真实 API 测试结果 ===');
    console.log('模型:        ' + MODEL);
    console.log('耗时:        ' + elapsed + 's');
    console.log('调用次数:    ' + calls.length + ' 次（失败 ' + calls.filter((c) => c.status !== 200).length + '）');
    console.log('输入 tokens: ' + usageTotals.input);
    console.log('输出 tokens: ' + usageTotals.output);
    console.log('估算费用:    $' + costPeak.toFixed(4) + '（峰值价，闲时约一半）');
    console.log('页面状态:    ' + result.report);
    console.log('语境 JSON:   ' + result.debug);
    console.log('');
    console.log('译文列表：');
    (result.translations || []).forEach((t, i) => console.log(i + 1 + '. ' + t));
    console.log('');
    console.log('结果已保存: ' + outJson);
    console.log('截图已保存: ' + outPng);

    const ok = /translated=15/.test(result.report) && result.translations.length === 15;
    if (!ok) process.exitCode = 1;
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
  console.error('真实测试失败：', (e && e.message) || e);
  process.exit(1);
});
