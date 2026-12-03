/* Chromium 浏览器兼容冒烟测试：
 * 1) 真实加载未打包扩展（Chrome / Edge / 其他 Chromium）
 * 2) 设置页写入配置，验证 storage 回读
 * 3) 网页自动注入 content script，通过后台 service worker 发消息触发翻译
 * 4) 校验四个默认快捷键在浏览器中真实注册
 * 用法：设置 BROWSER_PATH 后运行 node test/browser-compat-check.js
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { launch } = require('./browser-tool');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(getter, predicate, timeout = 5000) {
  const deadline = Date.now() + timeout;
  let value;
  while (Date.now() < deadline) {
    value = await getter();
    if (predicate(value)) return value;
    await sleep(100);
  }
  throw new Error('waitFor timeout; last value: ' + JSON.stringify(value));
}
const articleHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Browser compatibility article</title></head>
<body><main>
<h1>Browser compatibility and translation context</h1>
<p>Machine translation quality depends on the surrounding context, not only on the current sentence. A translator that sees the whole article can keep terminology and tone consistent across paragraphs.</p>
<p>When an extension runs in more than one Chromium browser, the same Manifest V3 service worker and content script should behave the same way. The storage API and message passing are shared by Chrome and Edge.</p>
<p>This short article exists to verify that the unpacked extension can inject its content script, call the background worker, receive mock translations, and update the page without browser-specific branches.</p>
</main></body></html>`;

async function main() {
  const server = http.createServer(async (req, res) => {
    if (req.url === '/compat-article.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(articleHtml);
      return;
    }
    if (req.url === '/api/chat/completions') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let content;
      try {
        const msg = JSON.parse(raw);
        const payload = JSON.parse(msg.messages.at(-1).content);
        if (Array.isArray(payload.blocks)) {
          content = JSON.stringify({
            translations: Object.fromEntries(payload.blocks.map((b) => [String(b.id), '【兼容】' + b.text]))
          });
        } else {
          content = JSON.stringify({ topic: '兼容性测试', style: '说明文', domain: '测试', terms: [], notes: '' });
        }
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: error.message } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  let browser;
  try {
    browser = await launch();
    await browser.open('options.html');
    const manifest = await browser.evaluate('chrome.runtime.getManifest()');
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.version, require('../manifest.json').version);
    assert.ok(manifest.commands, 'manifest must declare shortcuts');

    const commands = await browser.evaluate('chrome.commands.getAll()');
    const custom = commands.filter((command) => command.name !== '_execute_action');
    assert.equal(custom.length, 4, 'four custom commands expected');
    assert.ok(custom.every((command) => command.shortcut), 'all custom commands must have registered shortcuts');
    console.log('PASS shortcuts registered:', custom.map((command) => `${command.name}=${command.shortcut}`).join(', '));

    const marker = 'compat-' + Date.now();
    await sleep(300);
    await browser.evaluate(`(() => {
      chrome.storage.local.set({
        apiKey: 'compat-mock', baseUrl: ${JSON.stringify(baseUrl)}, model: 'mock',
        contextEnabled: false, thinkingMode: 'off', explainEnabled: false,
        autoTranslateOnOpen: false, selectionTranslate: false, jsonMode: true,
        display: 'replace', displayManual: true, settingsVersion: 2, compatMarker: ${JSON.stringify(marker)}
      }, () => {
        globalThis.__compatWrite = chrome.runtime.lastError ? 'error: ' + chrome.runtime.lastError.message : 'ok';
      });
      return true;
    })()`);
    const written = await waitFor(() => browser.evaluate('globalThis.__compatWrite'), (value) => value !== undefined);
    assert.equal(written, 'ok', 'storage write failed: ' + written);
    await browser.evaluate(`(() => {
      globalThis.__compatStored = undefined;
      chrome.storage.local.get('compatMarker', (value) => { globalThis.__compatStored = value.compatMarker; });
      return true;
    })()`);
    const stored = await waitFor(() => browser.evaluate('globalThis.__compatStored'), (value) => value !== undefined);
    assert.equal(stored, marker, 'storage round-trip failed');
    console.log('PASS extension storage round-trip');

    const article = await browser.newPage(`http://127.0.0.1:${port}/compat-article.html`);
    await browser.evaluate(`(() => {
      chrome.runtime.sendMessage({ type: 'getSettings' }, () => {});
      return true;
    })()`);

    const worker = await browser.serviceWorker();
    await worker.evaluate(`(() => {
      globalThis.__compatTabs = undefined;
      chrome.tabs.query({}, (tabs) => { globalThis.__compatTabs = tabs; });
      return true;
    })()`);
    const tabs = await waitFor(() => worker.evaluate('globalThis.__compatTabs'), (value) => value !== undefined);
    const pageTab = tabs.find((item) => (item.url || '').includes('/compat-article.html')) || tabs.find((item) => item.active);
    assert.ok(pageTab && typeof pageTab.id === 'number', 'article tab not found');
    const send = async (payload, timeout = 10000) => {
      await worker.evaluate(`(() => {
        globalThis.__compatReply = undefined;
        chrome.tabs.sendMessage(${pageTab.id}, ${JSON.stringify(payload)}, (reply) => {
          globalThis.__compatReply = chrome.runtime.lastError
            ? { error: chrome.runtime.lastError.message }
            : (reply === undefined ? { error: 'empty response' } : reply);
        });
        return true;
      })()`);
      return waitFor(() => worker.evaluate('globalThis.__compatReply'), (value) => value !== undefined, timeout);
    };
    const before = await send({ type: 'getStatus' });
    assert.ok(before && !before.error, 'content script did not answer getStatus: ' + JSON.stringify(before));
    assert.equal(before.running, false);
    console.log('PASS content script injected and reachable through service worker');

    const started = await send({ type: 'translateFast' });
    assert.ok(started && !started.error, 'translateFast failed: ' + JSON.stringify(started));
    let status = before;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      status = await send({ type: 'getStatus' });
      if (!status.error && status.translated > 0 && !status.running) break;
      await sleep(200);
    }
    assert.ok(status.translated > 0, 'no translated blocks: ' + JSON.stringify(status));
    assert.equal(status.failed, 0, 'translation failed: ' + JSON.stringify(status));
    const dom = await article.evaluate(`({ count: document.querySelectorAll('.ctx-trans').length, text: [...document.querySelectorAll('.ctx-trans')].map((node) => node.textContent).join('\\n') })`);
    assert.ok(dom.count > 0, 'translated DOM nodes missing');
    assert.match(dom.text, /【兼容】/, 'mock translation text missing from DOM');
    console.log(`PASS end-to-end translation: ${status.translated} blocks, ${dom.count} DOM nodes`);
    console.log('PASS compatibility check for', path.basename(process.env.BROWSER_PATH || process.env.CHROME_PATH || 'chrome'));
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
