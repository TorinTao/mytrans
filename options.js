/* 语境翻译 — 设置页逻辑 */
const $ = (id) => document.getElementById(id);

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function readForm() {
  const enhancedSites = String($('enhancedSites').value || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i);

  return {
    baseUrl: $('baseUrl').value.trim().replace(/\/+$/, ''),
    apiKey: $('apiKey').value.trim(),
    model: $('model').value.trim() || 'deepseek-flash',
    targetLang: $('targetLang').value.trim() || '中文（简体）',
    contextEnabled: $('contextEnabled').checked,
    thinkingMode: ['on', 'off', 'auto'].includes($('thinkingMode').value) ? $('thinkingMode').value : 'off',
    enhancedSites,
    settingsVersion: 2,
    range: $('range').value === 'page' ? 'page' : 'viewport',
    follow: $('follow').checked,
    translateTables: $('translateTables').checked,
    translateToc: $('translateToc').checked,
    display: $('display').value === 'bilingual' ? 'bilingual' : 'replace',
    headingDisplay: ['follow', 'replace', 'bilingual'].includes($('headingDisplay').value)
      ? $('headingDisplay').value
      : 'follow',
    animation: $('animation').checked,
    selectionTranslate: $('selectionTranslate').checked,
    autoTranslateOnOpen: $('autoTranslateOnOpen').checked,
    batchSize: clampNumber($('batchSize').value, 1, 30, 12),
    concurrency: clampNumber($('concurrency').value, 1, 4, 2),
    maxBlocks: clampNumber($('maxBlocks').value, 20, 2000, 300),
    jsonMode: $('jsonMode').checked
  };
}

function fillForm(settings) {
  $('baseUrl').value = settings.baseUrl || '';
  $('apiKey').value = settings.apiKey || '';
  $('model').value = settings.model || '';
  $('targetLang').value = settings.targetLang || '';
  $('enhancedSites').value = Array.isArray(settings.enhancedSites) ? settings.enhancedSites.join('\n') : '';
  $('contextEnabled').checked = settings.contextEnabled === true;
  $('thinkingMode').value = ['on', 'off', 'auto'].includes(settings.thinkingMode) ? settings.thinkingMode : 'off';
  $('range').value = settings.range === 'page' ? 'page' : 'viewport';
  $('follow').checked = settings.follow !== false;
  $('translateTables').checked = settings.translateTables === true;
  $('translateToc').checked = settings.translateToc !== false;
  $('display').value = settings.display === 'bilingual' ? 'bilingual' : 'replace';
  $('headingDisplay').value = ['follow', 'replace', 'bilingual'].includes(settings.headingDisplay)
    ? settings.headingDisplay
    : 'follow';
  $('animation').checked = settings.animation !== false;
  $('selectionTranslate').checked = settings.selectionTranslate !== false;
  $('autoTranslateOnOpen').checked = settings.autoTranslateOnOpen !== false;
  $('batchSize').value = settings.batchSize || 12;
  $('concurrency').value = settings.concurrency || 2;
  $('maxBlocks').value = settings.maxBlocks || 300;
  $('jsonMode').checked = settings.jsonMode !== false;
}

let msgTimer = null;
function showMsg(text, kind) {
  const el = $('msg');
  el.textContent = text;
  el.className = kind || '';
  clearTimeout(msgTimer);
  if (kind !== 'err') {
    msgTimer = setTimeout(() => {
      el.textContent = '';
      el.className = '';
    }, 4000);
  }
}

function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(null, (stored) => {
      const merged = { ...CTX_DEFAULTS, ...(stored || {}) };
      // 老配置迁移：v2 起默认快速翻译
      if (!stored || stored.settingsVersion !== 2) {
        merged.contextEnabled = false;
        merged.thinkingMode = 'off';
        merged.settingsVersion = 2;
        merged.enhancedSites = Array.isArray(merged.enhancedSites) ? merged.enhancedSites : [];
        try {
          chrome.storage.local.set(merged);
        } catch (e) {
          /* 忽略 */
        }
      }
      resolve(merged);
    });
  });
}

let loadedSettings = null;

function prepareSettings() {
  const form = readForm();
  form.displayManual = loadedSettings
    ? form.display !== loadedSettings.display
      ? true
      : loadedSettings.displayManual === true
    : false;
  return form;
}

function saveSettings(settings) {
  return new Promise((resolve) => {
    chrome.storage.local.set(settings, () => resolve(true));
  });
}

async function initialize() {
  loadedSettings = await loadSettings();
  fillForm(loadedSettings);
}

async function onSave(event) {
  event.preventDefault();
  const settings = prepareSettings();
  if (!/^https?:\/\//i.test(settings.baseUrl)) {
    showMsg('接口地址必须以 http:// 或 https:// 开头', 'err');
    return;
  }
  if (!settings.model) {
    showMsg('请填写模型名称', 'err');
    return;
  }
  await saveSettings(settings);
  loadedSettings = settings;
  fillForm(settings);
  showMsg('已保存。刷新目标网页后生效。', 'ok');
}

async function onTest() {
  const settings = prepareSettings();
  if (!/^https?:\/\//i.test(settings.baseUrl)) {
    showMsg('接口地址必须以 http:// 或 https:// 开头', 'err');
    return;
  }
  if (!settings.apiKey) {
    showMsg('请先填写 API Key', 'err');
    return;
  }
  await saveSettings(settings);
  loadedSettings = settings;
  showMsg('正在测试连接…');
  try {
    const resp = await new Promise((resolve) => chrome.runtime.sendMessage({ type: 'test' }, resolve));
    if (resp && resp.ok) {
      showMsg(`连接正常，延迟 ${resp.latency} ms`, 'ok');
    } else {
      showMsg('连接失败：' + ((resp && resp.error) || '未知错误'), 'err');
    }
  } catch (err) {
    showMsg('连接失败：' + (err.message || String(err)), 'err');
  }
}

$('form').addEventListener('submit', onSave);
$('btn-test').addEventListener('click', onTest);
$('btn-reset').addEventListener('click', async () => {
  if (!confirm('恢复默认设置？API Key 和接口地址会被清空。')) return;
  await saveSettings({ ...CTX_DEFAULTS });
  loadedSettings = { ...CTX_DEFAULTS };
  fillForm(CTX_DEFAULTS);
  showMsg('已恢复默认', 'ok');
});

initialize();
