/* 从保存的 arXiv 论文页面生成测试夹具：
 * 1) 去掉上一次运行留下的译文节点和 data-ctx 属性
 * 2) 注入模拟 chrome API + content.js（相当于扩展在页面里运行）
 *
 * 用法：
 *   node make-paper-fixture.js [源文件] [--real]
 * 默认输出 test/paper-test.html（模拟翻译）
 * --real 输出 test/paper-real-test.html（把请求转发给本地真实 API 代理）
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const real = args.includes('--real');
const inputArg = args.find((a) => !a.startsWith('--'));
const input = inputArg || path.join(__dirname, 'saved-page.html');
if (!fs.existsSync(input)) {
  console.error('用法: node test/make-paper-fixture.js <保存的论文 HTML 路径> [--real]');
  process.exit(1);
}
const outFile = path.join(__dirname, real ? 'paper-real-test.html' : 'paper-test.html');

let html = fs.readFileSync(input, 'utf8');
const before = html.length;

// 去掉上次运行留下的译文节点（只含纯文本，无嵌套结构）
html = html.replace(/<([a-zA-Z0-9]+)([^>]*\bclass="[^"]*ctx-trans[^"]*"[^>]*)>[\s\S]*?<\/\1>/g, '');

// 去掉上次运行留下的标记属性
html = html
  .replace(/\sdata-ctx-done="1"/g, '')
  .replace(/\sdata-ctx-translation="1"/g, '')
  .replace(/\sdata-ctx-ready="1"/g, '');

const settings = {
  apiKey: real ? 'paper-real-key' : 'paper-test-key',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  targetLang: '中文（简体）',
  contextEnabled: false,
  thinkingMode: 'off',
  enhancedSites: ['127.0.0.1'],
  settingsVersion: 2,
  batchSize: 8,
  concurrency: 2,
  maxBlocks: 300,
  maxCharsPerBatch: 3000,
  jsonMode: true,
  range: 'viewport',
  follow: true,
  translateTables: false
};

const sendMessage = real
  ? `sendMessage: function (msg, cb) {
        if (!msg || msg.type !== 'chat') return;
        window.__PAPER_STATS__ = window.__PAPER_STATS__ || { calls: 0 };
        window.__PAPER_STATS__.calls += 1;
        fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(msg)
        })
          .then(function (r) { return r.json(); })
          .then(function (data) { cb({ ok: data.ok, content: data.content, error: data.error }); })
          .catch(function (err) { cb({ ok: false, error: String(err && err.message ? err.message : err) }); });
      }`
  : `sendMessage: function (msg, cb) {
        if (!msg || msg.type !== 'chat') return;
        window.__PAPER_STATS__ = window.__PAPER_STATS__ || { calls: 0 };
        window.__PAPER_STATS__.calls += 1;
        var user = msg.messages[msg.messages.length - 1].content;
        var content;
        if (user.indexOf('"blocks"') >= 0) {
          var payload = JSON.parse(user);
          var translations = {};
          for (var i = 0; i < payload.blocks.length; i++) {
            var b = payload.blocks[i];
            translations[String(b.id)] = '【译文】' + b.text;
          }
          content = JSON.stringify({ translations: translations });
        } else {
          content = JSON.stringify({ topic: '记忆价值', style: '学术论文', domain: 'AI 智能体', terms: [], notes: '' });
        }
        setTimeout(function () { cb({ ok: true, content: content }); }, location.search.indexOf('slow=1') >= 0 ? 1800 : 5);
      }`;

const stub = `
<link rel="stylesheet" href="../content.css" />
<script>
  window.__CTX_TEST__ = location.search.indexOf('noauto=1') < 0;
  window.__PAPER_STATS__ = { calls: 0 };
  window.chrome = {
    runtime: {
      lastError: null,
      onMessage: { addListener: function () {} },
      ${sendMessage}
    },
    storage: {
      local: {
        get: function (keys, cb) { setTimeout(function () { cb(${JSON.stringify(settings)}); }, 0); }
      }
    }
  };
</script>
<script src="../content.js"></script>
`;

html = html.replace(/<\/body>/i, stub + '\n</body>');
fs.writeFileSync(outFile, html, 'utf8');

console.log('source bytes:', before);
console.log('fixture bytes:', html.length);
console.log('remaining ctx-trans:', (html.match(/class="[^"]*ctx-trans/g) || []).length);
console.log('remaining data-ctx-done:', (html.match(/data-ctx-done/g) || []).length);
console.log('written:', outFile);
