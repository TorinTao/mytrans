/* background.js 单元测试：用 vm 模拟 chrome API 与 fetch */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const dir = path.resolve(__dirname, '..');
const results = [];

function check(name, cond, extra) {
  results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
}

async function main() {
  const listeners = [];
  const commandListeners = [];
  const sentTabMessages = [];
  const store = {
    apiKey: 'test-key',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    thinkingMode: 'auto',
    jsonMode: true
  };

  let fetchCalls = [];
  let fetchImpl = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ choices: [{ message: { content: 'hello' } }] })
  });

  const ctx = {
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    chrome: {
      storage: {
        local: {
          get: (defaults, cb) => cb({ ...defaults, ...store })
        }
      },
      runtime: {
        onMessage: { addListener: (fn) => listeners.push(fn) },
        onInstalled: { addListener: () => {} },
        lastError: null,
        openOptionsPage: () => {}
      },
      commands: { onCommand: { addListener: (fn) => commandListeners.push(fn) } },
      scripting: {
        insertCSS: () => Promise.resolve(),
        executeScript: () => Promise.resolve()
      },
      tabs: {
        query: (info, cb) => {
          const tabs = [{ id: 1, url: 'https://example.com' }];
          if (cb) cb(tabs);
          return Promise.resolve(tabs);
        },
        sendMessage: (tabId, msg, cb) => {
          sentTabMessages.push({ tabId, msg });
          if (cb) setTimeout(() => cb({ ok: true }), 0);
          return Promise.resolve({ ok: true });
        }
      }
    },
    fetch: (url, init) => {
      fetchCalls.push({ url, init });
      return fetchImpl(url, init);
    }
  };
  vm.createContext(ctx);
  ctx.importScripts = (file) => {
    vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), ctx);
  };

  const source =
    fs.readFileSync(path.join(dir, 'background.js'), 'utf8') +
    '\n;globalThis.__bgTest = { callChat, normalizeBaseUrl, getSettings, DEFAULTS };';
  vm.runInContext(source, ctx, { filename: 'background.js' });

  const bg = ctx.__bgTest;

  // 1. URL 规范化
  check('normalizeBaseUrl strips trailing slash', bg.normalizeBaseUrl('https://api.deepseek.com/') === 'https://api.deepseek.com');
  check('normalizeBaseUrl keeps /v1', bg.normalizeBaseUrl('https://api.openai.com/v1/') === 'https://api.openai.com/v1');
  check('normalizeBaseUrl strips /chat/completions', bg.normalizeBaseUrl('https://x.com/chat/completions') === 'https://x.com');

  // 2. 正常请求
  fetchCalls = [];
  const content = await bg.callChat([{ role: 'user', content: 'hi' }], { temperature: 0.1 });
  check('callChat returns content', content === 'hello');
  check('callChat url correct', fetchCalls[0].url === 'https://api.deepseek.com/chat/completions', fetchCalls[0].url);
  check('callChat auth header', fetchCalls[0].init.headers.Authorization === 'Bearer test-key');
  const body = JSON.parse(fetchCalls[0].init.body);
  check('callChat json mode on', body.response_format && body.response_format.type === 'json_object');
  check('callChat model', body.model === 'deepseek-flash');
  check('callChat temperature', body.temperature === 0.1);
  check('callChat disables deepseek thinking by default', body.thinking && body.thinking.type === 'disabled', JSON.stringify(body.thinking));

  // 2b. 思考模式：内容脚本按页面传 on/off，设置里写 on 时后台默认开启
  fetchCalls = [];
  await bg.callChat([{ role: 'user', content: 'hi' }], { thinking: 'on' });
  const thinkingBody = JSON.parse(fetchCalls[0].init.body);
  check('callChat enables thinking when page requests it', thinkingBody.thinking && thinkingBody.thinking.type === 'enabled', JSON.stringify(thinkingBody.thinking));
  check('callChat sets reasoning_effort when thinking on', thinkingBody.reasoning_effort === 'high', String(thinkingBody.reasoning_effort));

  fetchCalls = [];
  await bg.callChat([{ role: 'user', content: 'hi' }], { thinking: 'off' });
  const offBody = JSON.parse(fetchCalls[0].init.body);
  check('callChat disables thinking when page requests off', offBody.thinking && offBody.thinking.type === 'disabled');

  fetchCalls = [];
  store.thinkingMode = 'on';
  await bg.callChat([{ role: 'user', content: 'hi' }]);
  const settingsOnBody = JSON.parse(fetchCalls[0].init.body);
  check('callChat enables thinking from settings when no page hint', settingsOnBody.thinking && settingsOnBody.thinking.type === 'enabled');
  store.thinkingMode = 'auto';

  fetchCalls = [];
  store.baseUrl = 'https://api.openai.com/v1';
  store.model = 'gpt-4o-mini';
  await bg.callChat([{ role: 'user', content: 'hi' }]);
  const openaiBody = JSON.parse(fetchCalls[0].init.body);
  check('callChat no thinking field for other providers', openaiBody.thinking === undefined);
  store.baseUrl = 'https://api.deepseek.com';
  store.model = 'deepseek-flash';

  // 3. 不支持 response_format 时自动降级
  fetchCalls = [];
  let attemptNo = 0;
  fetchImpl = async () => {
    attemptNo += 1;
    if (attemptNo === 1) {
      return {
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: { message: 'response_format is not supported' } })
      };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'fallback-ok' } }] }) };
  };
  const fallback = await bg.callChat([{ role: 'user', content: 'hi' }]);
  check('callChat json fallback content', fallback === 'fallback-ok');
  check('callChat fallback tries twice', fetchCalls.length === 2, String(fetchCalls.length));
  const fallbackBody = JSON.parse(fetchCalls[1].init.body);
  check('callChat fallback drops response_format', !fallbackBody.response_format);

  // 4. 没配置 key 时报错
  store.apiKey = '';
  let keyErr = '';
  try {
    await bg.callChat([{ role: 'user', content: 'hi' }]);
  } catch (e) {
    keyErr = e.message;
  }
  check('callChat without key throws', /API Key/.test(keyErr), keyErr);
  store.apiKey = 'test-key';

  // 5. 消息处理：test / chat 成功与失败
  const sendToBackground = (msg) =>
    new Promise((resolve) => {
      const handled = listeners[0](msg, {}, resolve);
      if (!handled && msg.type !== 'getStatus') {
        // 同步返回 false 时不会调用 resolve，用超时兜底
        setTimeout(() => resolve({ ok: false, error: 'no-handler' }), 200);
      }
    });

  fetchImpl = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: '可用' } }] }) });
  const testResp = await sendToBackground({ type: 'test' });
  check('message test ok', testResp.ok === true && typeof testResp.latency === 'number', JSON.stringify(testResp));

  const chatResp = await sendToBackground({ type: 'chat', messages: [{ role: 'user', content: 'hi' }] });
  check('message chat ok', chatResp.ok === true && chatResp.content === '可用', JSON.stringify(chatResp));

  fetchImpl = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'invalid key' } }) });
  const badResp = await sendToBackground({ type: 'chat', messages: [{ role: 'user', content: 'hi' }] });
  check('message chat error surfaces', badResp.ok === false && /401/.test(badResp.error), JSON.stringify(badResp));

  // 6. 快捷键命令分发
  const sleepTick = () => new Promise((resolve) => setTimeout(resolve, 30));
  const commandCases = [
    ['toggle-translate', 'toggle'],
    ['translate-fast', 'translateFast'],
    ['translate-precise', 'translatePrecise'],
    ['translate-start', 'translateStart']
  ];
  for (const [command, expected] of commandCases) {
    sentTabMessages.length = 0;
    commandListeners.forEach((fn) => fn(command));
    await sleepTick();
    check('快捷键 ' + command, sentTabMessages.some((m) => m.msg && m.msg.type === expected), JSON.stringify(sentTabMessages));
  }

  const total = results.length;
  const passed = results.filter((r) => r.startsWith('PASS')).length;
  console.log(results.join('\n'));
  console.log(`\n${passed}/${total} passed`);
  if (passed !== total) process.exitCode = 1;
}

main().catch((e) => {
  console.error('TEST CRASH:', e);
  process.exitCode = 1;
});

