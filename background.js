/* 语境翻译 — 后台服务：统一转发大模型请求（自带 API Key） */
importScripts('shared.js');

const DEFAULTS = globalThis.CTX_DEFAULTS;

/* ---------------- 设置 ---------------- */
function getSettings() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(DEFAULTS, (stored) => resolve({ ...DEFAULTS, ...(stored || {}) }));
    } catch (e) {
      resolve({ ...DEFAULTS });
    }
  });
}

function normalizeBaseUrl(base) {
  let b = String(base || '').trim();
  b = b.replace(/\/+$/, '');
  b = b.replace(/\/chat\/completions$/i, '');
  return b || 'https://api.deepseek.com';
}

/* ---------------- 网络请求 ---------------- */
async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') throw new Error('请求超时（120 秒），请检查网络或接口地址');
    throw new Error('网络请求失败：' + (err && err.message ? err.message : String(err)));
  } finally {
    clearTimeout(timer);
  }
}

async function callChat(messages, opts = {}) {
  const settings = await getSettings();
  const apiKey = opts.apiKey || settings.apiKey;
  if (!apiKey) throw new Error('未配置 API Key，请先在扩展设置里填写');

  const baseUrl = normalizeBaseUrl(opts.baseUrl || settings.baseUrl);
  const url = baseUrl + '/chat/completions';
  const useJson = opts.jsonMode === undefined ? !!settings.jsonMode : !!opts.jsonMode;
  const body = {
    model: opts.model || settings.model || 'deepseek-flash',
    messages,
    temperature: opts.temperature !== undefined ? opts.temperature : 0.3,
    max_tokens: Math.max(16, Number(opts.maxTokens) || 4096),
    stream: false
  };
  // 思考模式：内容脚本按页面类型传入 on/off；没传时用设置里的值（auto 视为关闭）
  if (/deepseek\.com/i.test(baseUrl) && /^deepseek/i.test(body.model)) {
    let thinking = opts.thinking;
    if (thinking !== 'on' && thinking !== 'off') {
      thinking = settings.thinkingMode === 'on' ? 'on' : 'off';
    }
    body.thinking = { type: thinking === 'on' ? 'enabled' : 'disabled' };
    if (thinking === 'on') body.reasoning_effort = 'high';
  }
  if (useJson) body.response_format = { type: 'json_object' };

  async function attempt(withJson) {
    const payload = { ...body };
    if (!withJson) delete payload.response_format;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + apiKey
        },
        body: JSON.stringify(payload)
      },
      120000
    );
    const raw = await res.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      /* 非 JSON 响应，下面按错误处理 */
    }
    if (!res.ok) {
      const detail =
        (data && data.error && (data.error.message || data.error.code)) ||
        raw.slice(0, 300) ||
        '未知错误';
      const err = new Error('API ' + res.status + '：' + detail);
      err.status = res.status;
      err.withJson = withJson;
      throw err;
    }
    const content =
      data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      (data.choices[0].message.content || '');
    return content || '';
  }

  try {
    return await attempt(useJson);
  } catch (err) {
    // 部分兼容接口不支持 response_format，自动降级重试一次
    if (useJson && err.status === 400 && /response_format|json_object|json mode|not support/i.test(String(err.message))) {
      return await attempt(false);
    }
    throw err;
  }
}

/* ---------------- 消息处理 ---------------- */
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const type = msg && msg.type;

  if (type === 'chat') {
    callChat(msg.messages || [], msg)
      .then((content) => sendResponse({ ok: true, content }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (type === 'test') {
    const started = Date.now();
    callChat([{ role: 'user', content: '请只回复两个字：可用' }], {
      jsonMode: false,
      apiKey: msg.apiKey,
      baseUrl: msg.baseUrl,
      model: msg.model,
      maxTokens: 16,
      temperature: 0
    })
      .then((content) =>
        sendResponse({ ok: true, latency: Date.now() - started, content: String(content).slice(0, 40) })
      )
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  if (type === 'getSettings') {
    getSettings()
      .then((settings) => sendResponse({ ok: true, settings }))
      .catch((err) => sendResponse({ ok: false, error: err.message || String(err) }));
    return true;
  }

  return false;
});

/* ---------------- 快捷键 ---------------- */
async function sendToTab(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return;
  } catch (e) {
    /* 旧标签页里可能还没注入 content script（例如刚装完扩展），按需注入后重试 */
  }
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tabId, message);
  } catch (e) {
    /* chrome://、edge://、扩展商店等页面无法注入，忽略 */
  }
}

async function handleCommand(command) {
  const messages = {
    'toggle-translate': { type: 'toggle' },
    'translate-fast': { type: 'translateFast' },
    'translate-precise': { type: 'translatePrecise' },
    'translate-start': { type: 'translateStart' }
  };
  const message = messages[command];
  if (!message) return;
  let tabs;
  try {
    tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch (e) {
    return;
  }
  const tab = tabs && tabs[0];
  if (!tab || typeof tab.id !== 'number') return;
  await sendToTab(tab.id, message);
}

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener((command) => {
    void handleCommand(command);
  });
}

/* ---------------- 安装引导 ---------------- */
chrome.runtime.onInstalled.addListener((details) => {
  if (details && details.reason === 'install' && chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  }
});
