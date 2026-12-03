/* 语境翻译 — 设置页逻辑 */
const $ = (id) => document.getElementById(id);
const settingsPages = [...document.querySelectorAll('#form > section')];
const settingsLinks = [...document.querySelectorAll('.side-nav a')];

function showSettingsPage(id, navigate = false) {
  const page = settingsPages.find(section => section.id === id) || settingsPages[0];
  const changed = page.hidden;
  const hiddenFocus = settingsPages.some(section => section !== page && section.contains(document.activeElement));
  if (navigate && location.hash !== '#' + page.id) history.pushState(null, '', '#' + page.id);
  for (const section of settingsPages) section.hidden = section !== page;
  for (const link of settingsLinks) {
    if (link.hash === '#' + page.id) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('btn-test').hidden = page.id !== 'connection';
  if (hiddenFocus) settingsLinks.find(link => link.hash === '#' + page.id).focus({preventScroll:true});
  if (changed) window.scrollTo(0, 0);
}

function followSettingsLocation() { showSettingsPage(location.hash.slice(1)); }
for (const link of settingsLinks) link.addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return;
  event.preventDefault();showSettingsPage(link.hash.slice(1), true);
});
window.addEventListener('hashchange', followSettingsLocation);
window.addEventListener('popstate', followSettingsLocation);
// Hidden sections retain their draft values and still participate in saving.
// Reveal invalid inputs before the browser attempts to focus them.
$('form').addEventListener('invalid', event => {
  const section = event.target.closest('#form > section');
  if (section) showSettingsPage(section.id, true);
  for (let parent = event.target.parentElement; parent && parent !== section; parent = parent.parentElement) {
    if (parent.tagName === 'DETAILS') parent.open = true;
  }
}, true);
followSettingsLocation();

function revealSetting(id) {
  showSettingsPage($(id).closest('section').id, true);
  $(id).focus();
}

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
    explainEnabled: $('explainEnabled').checked,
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
  $('explainEnabled').checked = settings.explainEnabled !== false;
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
let baseline = '';
function updateSaveState() {
  if (!baseline) return;
  $('save-state').textContent = JSON.stringify(readForm()) === baseline ? '设置已保存' : '有未保存的更改';
}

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
    try {
      chrome.storage.local.set(settings, () => {
        resolve(!chrome.runtime.lastError);
      });
    } catch (e) {
      resolve(false);
    }
  });
}

async function initialize() {
  loadedSettings = await loadSettings();
  fillForm(loadedSettings);
  baseline = JSON.stringify(readForm());updateSaveState();
}

async function onSave(event) {
  event.preventDefault();
  const settings = prepareSettings();
  if (!/^https?:\/\//i.test(settings.baseUrl)) {
    revealSetting('baseUrl');
    showMsg('接口地址必须以 http:// 或 https:// 开头', 'err');
    return;
  }
  if (!settings.model) {
    revealSetting('model');
    showMsg('请填写模型名称', 'err');
    return;
  }
  const saved = await saveSettings(settings);
  if (!saved) {
    updateSaveState();
    showMsg('保存失败，请重试。', 'err');
    return;
  }
  loadedSettings = settings;
  fillForm(settings);
  baseline = JSON.stringify(readForm());updateSaveState();
  showMsg('已保存。刷新目标网页后生效。', 'ok');
}

async function onTest() {
  const settings = prepareSettings();
  if (!/^https?:\/\//i.test(settings.baseUrl)) {
    revealSetting('baseUrl');
    showMsg('接口地址必须以 http:// 或 https:// 开头', 'err');
    return;
  }
  if (!settings.apiKey) {
    revealSetting('apiKey');
    showMsg('请先填写 API Key', 'err');
    return;
  }
  showMsg('正在测试连接…');
  $('btn-test').disabled = true;
  try {
    const resp = await new Promise((resolve) => chrome.runtime.sendMessage({ type: 'test', apiKey:settings.apiKey, baseUrl:settings.baseUrl, model:settings.model }, resolve));
    if (resp && resp.ok) {
      showMsg(`连接正常，延迟 ${resp.latency} ms`, 'ok');
    } else {
      showMsg('连接失败：' + ((resp && resp.error) || '未知错误'), 'err');
    }
  } catch (err) {
    showMsg('连接失败：' + (err.message || String(err)), 'err');
  } finally { $('btn-test').disabled = false; }
}

$('form').addEventListener('submit', onSave);
$('form').addEventListener('input', updateSaveState);
$('form').addEventListener('change', updateSaveState);
$('btn-test').addEventListener('click', onTest);
$('btn-reset').addEventListener('click', async () => {
  if (!confirm('恢复默认设置？API Key 和接口地址会被清空。')) return;
  if (!(await saveSettings({ ...CTX_DEFAULTS }))) {
    showMsg('恢复默认失败，请重试。', 'err');
    return;
  }
  loadedSettings = { ...CTX_DEFAULTS };
  fillForm(CTX_DEFAULTS);
  baseline = JSON.stringify(readForm());updateSaveState();
  showMsg('已恢复默认', 'ok');
});

initialize();
