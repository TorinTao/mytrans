/* 语境翻译 — popup 逻辑 */
const $ = (id) => document.getElementById(id);

let tabId = null;
let tabUrl = '';
let timer = null;
let unavailable = false;
let settings = { ...(typeof CTX_DEFAULTS !== 'undefined' ? CTX_DEFAULTS : {}) };
const HINT_HTML = document.getElementById('hint').innerHTML;

function normalizeSite(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
}

function getHost() {
  try {
    return new URL(tabUrl).hostname.toLowerCase();
  } catch (e) {
    return '';
  }
}

function matchSite(host, list) {
  if (!host || !Array.isArray(list)) return false;
  return list.some((raw) => {
    const pattern = normalizeSite(raw);
    if (!pattern) return false;
    return host === pattern || host.endsWith('.' + pattern);
  });
}

function isEnhanced() {
  return matchSite(getHost(), settings.enhancedSites);
}

// 论文站点：已加入增强列表，或 arXiv / DOI 等常见论文域名
function isPaperSite() {
  if (isEnhanced()) return true;
  return /(arxiv\\.org|doi\\.org|pubmed|ncbi\\.nlm\\.nih\\.gov|ieee|acm\\.org|springer|nature\\.com|sciencedirect|semanticscholar|openreview|jmlr|neurips|aclanthology|proceedings)/.test(String(tabUrl || '').toLowerCase());
}

/* 老配置迁移：v2 起默认快速翻译 */
function migrateSettings() {
  if (settings.settingsVersion === 2) return false;
  const next = {
    ...settings,
    contextEnabled: false,
    thinkingMode: 'off',
    settingsVersion: 2,
    enhancedSites: Array.isArray(settings.enhancedSites) ? settings.enhancedSites : []
  };
  settings = next;
  try {
    chrome.storage.local.set(next);
  } catch (e) {
    /* 忽略 */
  }
  return true;
}

function sendTab(message) {
  return new Promise((resolve) => {
    if (typeof tabId !== 'number') {
      resolve({ ok: false, error: 'no-tab' });
      return;
    }
    try {
      chrome.tabs.sendMessage(tabId, message, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: 'no-content' });
          return;
        }
        resolve(resp || { ok: false, error: 'empty-response' });
      });
    } catch (e) {
      resolve({ ok: false, error: 'no-content' });
    }
  });
}

/* 旧标签页可能还没注入 content script（例如刚安装完扩展），按需注入 */
async function injectContent() {
  if (typeof tabId !== 'number' || !/^https?:/i.test(tabUrl)) return false;
  try {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return true;
  } catch (e) {
    return false;
  }
}

async function performAction(message) {
  let resp = await sendTab(message);
  if (resp && resp.error === 'no-content') {
    const injected = await injectContent();
    if (injected) resp = await sendTab(message);
  }
  return resp;
}

function setBadge(text, kind) {
  const el = $('badge');
  el.textContent = text;
  el.className = 'badge' + (kind ? ' ' + kind : '');
}

function setDot(kind) {
  const colors = { ok: 'var(--ok)', warn: 'var(--warn)', err: 'var(--err)', accent: 'var(--pink)' };
  $('dot').style.background = colors[kind] || colors.accent;
}

function renderSite() {
  const host = getHost();
  const btn = $('btn-enhanced');
  const label = $('site-host');
  const enabled = !!host && /^https?:/i.test(tabUrl);
  label.textContent = host || '—';
  btn.disabled = !enabled;
  if (!enabled) {
    btn.textContent = '不可用';
    btn.classList.remove('active');
    return;
  }
  const enhanced = matchSite(host, settings.enhancedSites);
  btn.textContent = enhanced ? '已增强 · 移除' : '加入增强';
  btn.classList.toggle('active', enhanced);
}

function renderChips() {
  const headMap = { follow: '同正文', replace: '覆盖', bilingual: '双语' };
  const rangeMap = { viewport: '可视区', page: '整页' };
  const enhanced = isEnhanced();
  const mode = enhanced ? '增强' : settings.contextEnabled ? '语境' : '快速';
  const rows = [
    ['模式', mode, enhanced],
    ['正文', settings.display === 'bilingual' ? '双语' : '覆盖'],
    ['标题', headMap[settings.headingDisplay] || '同正文'],
    ['范围', rangeMap[settings.range] || '可视区']
  ];
  $('chips').innerHTML = rows
    .map(([k, v, accent]) => `<span class="chip${accent ? ' accent' : ''}">${k} <b>${v}</b></span>`)
    .join('');
}

function setProgress(percent) {
  const wrap = $('progress-wrap');
  if (percent == null) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  $('progress').style.width = Math.max(2, Math.min(100, Math.round(percent))) + '%';
}

function modeHint() {
  const enhanced = isEnhanced();
  if (enhanced) return '增强站点：自动开启语境分析 + 思考模式，翻得更准，也更慢一点';
  if (settings.contextEnabled) return '语境模式：翻译前先分析全文语境，术语和语气更统一';
  return '快速模式：不分析语境、不开启思考，速度优先；可在设置或本页增强站点里按需开启';
}

function render(status) {
  const main = $('btn-main');
  const toggle = $('btn-toggle');
  const retrans = $('btn-retranslate');
  $('hint').innerHTML = HINT_HTML;

  if (unavailable) {
    setBadge('不可用', 'err');
    setDot('err');
    $('status-text').textContent = '当前页面无法使用';
    $('status-sub').textContent = 'chrome://、扩展商店、PDF 阅读器等页面不支持注入脚本，请打开普通网页后重试。';
    $('hint').innerHTML = '打开普通网页后，再点扩展图标即可开始翻译';
    setProgress(null);
    main.disabled = true;
    toggle.disabled = true;
    retrans.disabled = true;
    return;
  }

  const translated = status.translated || 0;
  const pending = status.pending || 0;
  const busy = status.running || status.following;

  if (status.running) {
    setBadge('翻译中', 'warn');
    setDot('warn');
    $('status-text').textContent = `正在翻译 ${status.done + status.failed}/${status.total} 段`;
    $('status-sub').textContent = modeHint();
    const total = Math.max(1, status.total || 1);
    setProgress(((status.done + status.failed) / total) * 100);
    main.textContent = '停止';
    main.disabled = false;
  } else if (status.following) {
    setBadge('已翻译', 'ok');
    setDot('ok');
    $('status-text').textContent = `已翻译 ${translated} 段`;
    $('status-sub').textContent = `滚动页面会自动继续，剩余 ${pending} 段`;
    setProgress((translated / Math.max(1, translated + pending)) * 100);
    main.textContent = '停止';
    main.disabled = false;
  } else if (translated > 0) {
    setBadge(status.hidden ? '已隐藏' : '已完成', status.hidden ? '' : 'ok');
    setDot(status.hidden ? 'accent' : 'ok');
    $('status-text').textContent = status.hidden ? `译文已隐藏（${translated} 段）` : `翻译完成 ${translated} 段`;
    $('status-sub').textContent = status.hidden
      ? '点「显示译文」恢复中文，或继续阅读并翻译新内容'
      : pending > 0
        ? `还有 ${pending} 段未翻译，可继续向下阅读或点「继续翻译」`
        : modeHint();
    setProgress(null);
    main.textContent = pending > 0 && !status.hidden ? '继续翻译' : '翻译完成';
    main.disabled = pending === 0 || status.hidden;
  } else {
    setBadge('就绪', '');
    setDot('accent');
    $('status-text').textContent = '准备翻译';
    $('status-sub').textContent = modeHint();
    setProgress(null);
    main.textContent = '翻译本页';
    main.disabled = false;
  }

  toggle.disabled = translated === 0;
  toggle.textContent = status.hidden ? '显示译文' : '隐藏译文';
  retrans.disabled = translated === 0 || busy;
}

async function refresh() {
  const status = await sendTab({ type: 'getStatus' });
  if (status.error === 'no-content' || status.error === 'no-tab') {
    if (!unavailable) {
      unavailable = true;
      render({});
    }
    return;
  }
  unavailable = false;
  render(status);
}

function effectiveMode() {
  if (isEnhanced()) return 'enhanced';
  return settings.contextEnabled ? 'context' : 'fast';
}

function syncHideSwitch() {
  const hide = settings.display !== 'bilingual';
  $('hide-original').checked = hide;
  $('hide-hint').textContent = hide ? '译文替换原文' : '原文 + 译文对照';
}

// 快速模式默认隐藏原文；语境 / 增强模式默认不隐藏（用户手动改过则不再自动改）
function applyDisplayDefault() {
  if (settings.displayManual) return;
  const wantHide = effectiveMode() === 'fast';
  const target = wantHide ? 'replace' : 'bilingual';
  if (settings.display !== target) {
    settings.display = target;
    try {
      chrome.storage.local.set({ display: target });
    } catch (e) {
      /* 忽略 */
    }
  }
}

let autoStarted = false;

async function maybeAutoTranslate() {
  if (autoStarted || unavailable) return;
  if (settings.autoTranslateOnOpen === false) return;
  if (!isPaperSite() || !/^https?:/i.test(tabUrl)) return;
  const status = await sendTab({ type: 'getStatus' });
  if (!status || status.error) return;
  if (status.running || status.following || (status.translated || 0) > 0) return;
  autoStarted = true;
  void performAction({ type: 'translate' });
  setTimeout(refresh, 350);
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab ? tab.id : null;
  tabUrl = (tab && tab.url) || '';

  settings = await new Promise((resolve) => chrome.storage.local.get(CTX_DEFAULTS, resolve));
  migrateSettings();
  applyDisplayDefault();
  renderChips();
  renderSite();
  syncHideSwitch();
  $('key-tip').textContent = settings.apiKey ? '' : '未配置 API Key';

  await refresh();
  if (unavailable) {
    const injected = await injectContent();
    if (injected) {
      unavailable = false;
      await refresh();
    }
  }
  await maybeAutoTranslate();
  timer = setInterval(refresh, 700);
}

$('btn-main').addEventListener('click', () => {
  if (unavailable) return;
  const label = $('btn-main').textContent;
  if (label === '停止') {
    void performAction({ type: 'stop' });
  } else {
    void performAction({ type: 'translate' });
  }
  setTimeout(refresh, 250);
});

$('btn-toggle').addEventListener('click', () => {
  if (unavailable) return;
  void performAction({ type: 'toggle' });
  setTimeout(refresh, 250);
});

$('btn-retranslate').addEventListener('click', () => {
  if (unavailable) return;
  void performAction({ type: 'retranslate' });
  setTimeout(refresh, 250);
});

$('btn-enhanced').addEventListener('click', () => {
  if (unavailable) return;
  const host = getHost();
  if (!host) return;
  const list = Array.isArray(settings.enhancedSites) ? settings.enhancedSites.slice() : [];
  const idx = list.findIndex((raw) => normalizeSite(raw) === host || host.endsWith('.' + normalizeSite(raw)));
  if (idx >= 0) list.splice(idx, 1);
  else list.push(host);
  settings.enhancedSites = list;
  try {
    chrome.storage.local.set({ enhancedSites: list });
  } catch (e) {
    /* 忽略 */
  }
  renderSite();
  renderChips();
  // 让下一次「翻译」立即生效
  if (!unavailable) refresh();
});

$('hide-original').addEventListener('change', (e) => {
  settings.display = e.target.checked ? 'replace' : 'bilingual';
  settings.displayManual = true;
  try {
    chrome.storage.local.set({ display: settings.display, displayManual: true });
  } catch (err) {
    /* 忽略 */
  }
  renderChips();
  syncHideSwitch();
});

window.addEventListener('unload', () => {
  if (timer) clearInterval(timer);
});

init();
