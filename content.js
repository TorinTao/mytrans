/* 语境翻译 — 内容脚本
 * 流程：抽取正文块 →（可选）只翻译当前可视区 → 让模型先分析全文语境 → 逐批翻译 → 双语对照渲染
 * 公式：把行内 MathML/公式替换成占位符发给模型，渲染时把原始公式节点克隆回译文，避免公式被翻译成乱码
 */
(() => {
  'use strict';
  if (window.__ctxTranslateInjected) return;
  window.__ctxTranslateInjected = true;
  try {
    document.documentElement.setAttribute('data-ctx-ready', '1');
  } catch (e) {
    /* 某些文档结构下忽略 */
  }

  const FALLBACK_SETTINGS = {
    apiKey: '',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    targetLang: '中文（简体）',
    contextEnabled: false,
    thinkingMode: 'off', // auto | on | off
    enhancedSites: [],
    settingsVersion: 2,
    batchSize: 12,
    concurrency: 2,
    maxBlocks: 300,
    maxCharsPerBatch: 3500,
    jsonMode: true,
    range: 'viewport', // viewport | page
    follow: true, // 可视区模式下，滚动时自动翻译新出现的段落
    translateTables: false, // 是否翻译表格单元格
    translateToc: true, // 是否翻译目录/文章内导航
    display: 'replace', // 正文：replace 覆盖原文（默认） | bilingual 双语对照
    headingDisplay: 'follow', // 标题：follow 同正文 | replace 覆盖原文 | bilingual 双语对照
    animation: true, // 翻译中的段落高亮动画
    selectionTranslate: true, // 划词翻译
    explainEnabled: true // 概念解释（中译中）：自动标出难懂术语，点 💡 看外行版详解，可再点“再简单点”
  };

  const MATH_SELECTOR = [
    'math',
    'mjx-container',
    '.katex',
    '.katex-display',
    '.MathJax',
    '.MathJax_Display',
    '.mjx-chtml',
    '.mjx-math',
    '.ltx_Math'
  ].join(',');

  // 硬跳过：这些元素里的内容永远不翻
  const HARD_SKIP = [
    'script', 'style', 'noscript', 'textarea', 'input', 'select', 'option',
    'code', 'pre', 'svg', 'canvas', 'video', 'audio', 'template', 'iframe', 'object',
    '[aria-hidden="true"]', '[contenteditable="true"]',
    '.ctx-ui', '.ctx-trans', '.ctx-sel-btn', '.ctx-sel-card',
    'math', 'mjx-container', '.katex', '.katex-display', '.MathJax', '.MathJax_Display', '.mjx-chtml',
    '.ltx_equation', '.ltx_eqn_table', '.ltx_eqn_cell'
  ].join(',');

  // 页面框架跳过（导航/页眉/页脚/侧栏），但目录类元素例外
  const STRUCTURAL_SKIP = [
    'nav', 'header', 'footer', 'aside',
    '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]'
  ].join(',');

  // 目录/文章内导航
  const TOC_SELECTOR = [
    '.ltx_TOC', '.ltx_page_navbar',
    '[role="doc-toc"]',
    '[class*="toc" i]', '[id*="toc" i]',
    '[class*="table-of-contents" i]',
    '[class*="catalog" i]', '[class*="outline" i]'
  ].join(',');

  const BLOCK_SELECTOR =
    'p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, dd, dt, figcaption, summary';
  const RENDER_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'FIGCAPTION', 'SUMMARY']);

  const state = {
    settings: { ...FALLBACK_SETTINGS },
    running: false,
    following: false,
    abort: false,
    context: null,
    thinking: 'off',
    enhanced: false,
    contextOn: false,
    blocks: [],
    pending: [],
    total: 0,
    done: 0,
    failed: 0,
    scrollHandler: null,
    clickHandler: null,
    scrollTimer: null,
    followAgain: false,
    explainQueue: [],
    explaining: false,
    explainGen: 0,
    explainCount: 0
  };

  let hudEl = null;
  let hudTimer = null;

  /* ---------------- 工具函数 ---------------- */
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function normalizeText(node) {
    const raw = node && node.textContent != null ? node.textContent : '';
    return String(raw || '').replace(/\s+/g, ' ').trim();
  }

  function meaningful(text) {
    if (!text || text.length < 4) return false;
    const stripped = text.replace(/[\s\d\p{P}\p{S}]/gu, '');
    if (stripped.length < 2) return false;
    return stripped.length / text.length > 0.25;
  }

  function parseJSON(raw) {
    if (!raw) throw new Error('模型返回空内容');
    let text = String(raw).trim();
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try {
      return JSON.parse(text);
    } catch (e) {
      /* 继续尝试提取花括号 */
    }
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const body = text.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
      try {
        return JSON.parse(body);
      } catch (e) {
        /* 忽略 */
      }
    }
    throw new Error('模型返回的不是合法 JSON');
  }

  function readSettings() {
    return new Promise((resolve) => {
      const fallback = { ...FALLBACK_SETTINGS };
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
        state.settings = fallback;
        resolve(state.settings);
        return;
      }
      try {
        chrome.storage.local.get(null, (stored) => {
          const merged = { ...fallback, ...(stored || {}) };
          // 老配置迁移：v2 起默认快速翻译（不语境、不思考），增强站点仍强制增强
          if (!stored || stored.settingsVersion !== 2) {
            merged.contextEnabled = false;
            merged.thinkingMode = 'off';
            merged.settingsVersion = 2;
            try {
              chrome.storage.local.set(merged);
            } catch (e) {
              /* 忽略存储失败 */
            }
          }
          state.settings = merged;
          resolve(state.settings);
        });
      } catch (e) {
        state.settings = fallback;
        resolve(state.settings);
      }
    });
  }

  // 命中增强站点的页面：强制「语境分析 + 思考模式」
  function matchEnhancedSite() {
    const list = Array.isArray(state.settings.enhancedSites) ? state.settings.enhancedSites : [];
    if (!list.length) return false;
    const host = String(location.hostname || '').toLowerCase();
    if (!host) return false;
    return list.some((raw) => {
      const pattern = String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/^www\./, '');
      if (!pattern) return false;
      return host === pattern || host.endsWith('.' + pattern);
    });
  }

  // 论文/技术内容需要精度时开启思考模式；普通网页保持关闭以节省时间和费用
  function resolveThinkingMode() {
    const mode = state.settings.thinkingMode;
    if (mode === 'on' || mode === 'off') return mode;
    if (mode !== 'auto') return 'off';

    const url = String(location.href || '').toLowerCase();
    if (/(arxiv\.org|doi\.org|pubmed|ncbi\.nlm\.nih\.gov|ieee|acm\.org|springer|nature\.com|sciencedirect|semanticscholar|openreview|jmlr|neurips|aclanthology|proceedings)/.test(url)) {
      return 'on';
    }
    if (document.querySelectorAll('math').length >= 5) return 'on';
    if (document.querySelector('meta[name="citation_title"], meta[name="dc.title"], meta[name="DC.Title"], meta[name="citation_doi"]')) {
      return 'on';
    }
    if (document.querySelector('.ltx_page_main, .ltx_TOC')) return 'on'; // LaTeXML 论文页面
    return 'off';
  }

  function sendChat(messages, opts = {}) {
    return new Promise((resolve, reject) => {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
        reject(new Error('当前不在扩展环境中'));
        return;
      }
      try {
        chrome.runtime.sendMessage({ type: 'chat', messages, ...opts }, (resp) => {
          const err = chrome.runtime.lastError;
          if (err) {
            reject(new Error(err.message || String(err)));
            return;
          }
          if (!resp) {
            reject(new Error('后台服务没有响应'));
            return;
          }
          if (!resp.ok) {
            reject(new Error(resp.error || '请求失败'));
            return;
          }
          resolve(resp.content);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  /* ---------------- 悬浮状态提示 ---------------- */
  function ensureHud() {
    if (hudEl && hudEl.isConnected) return hudEl;
    hudEl = document.createElement('div');
    hudEl.id = 'ctx-hud';
    hudEl.className = 'ctx-ui';
    hudEl.setAttribute('data-ctx-ui', '1');
    (document.body || document.documentElement).appendChild(hudEl);
    return hudEl;
  }

  function showHud(text, opts = {}) {
    const el = ensureHud();
    el.textContent = text;
    el.classList.toggle('ctx-hud-error', !!opts.error);
    el.classList.add('ctx-hud-show');
    clearTimeout(hudTimer);
    if (opts.autoHide) {
      hudTimer = setTimeout(() => {
        if (hudEl) hudEl.classList.remove('ctx-hud-show');
      }, opts.autoHide);
    }
  }

  function hideHud() {
    if (hudEl) hudEl.classList.remove('ctx-hud-show');
  }

  /* ---------------- 正文抽取 ---------------- */
  function visibleBlock(el, margin = 250) {
    const rect = el.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return false;
    return rect.bottom >= -margin && rect.top <= window.innerHeight + margin;
  }

  function buildBlock(el) {
    const maths = Array.from(el.querySelectorAll(MATH_SELECTOR));
    const clone = el.cloneNode(true);
    let tokens = 0;
    if (maths.length) {
      const clonedMath = Array.from(clone.querySelectorAll(MATH_SELECTOR));
      const count = Math.min(clonedMath.length, maths.length);
      for (let i = 0; i < count; i += 1) {
        clonedMath[i].replaceWith(clone.ownerDocument.createTextNode('⟦MATH' + (i + 1) + '⟧'));
        tokens += 1;
      }
    }
    const text = normalizeText(clone);
    return { el, text, maths: maths.slice(0, tokens) };
  }

  function isToc(el) {
    if (!state.settings.translateToc) return false;
    if (el.closest(TOC_SELECTOR)) return true;
    // 通用启发式：导航区里的链接大多是页内锚点 => 当作目录
    const nav = el.closest('nav, aside, [role="navigation"]');
    if (nav) {
      const links = nav.querySelectorAll('a[href]');
      if (links.length >= 3) {
        let hashLinks = 0;
        for (const a of links) {
          if ((a.getAttribute('href') || '').trim().startsWith('#')) hashLinks += 1;
        }
        if (hashLinks / links.length >= 0.3) return true;
      }
    }
    return false;
  }

  function shouldSkip(el) {
    if (el.closest(HARD_SKIP)) return true;
    if (!isToc(el) && el.closest(STRUCTURAL_SKIP)) return true;
    // 图表：只翻译图注（figcaption），跳过图表内容本体
    const figure = el.closest('figure, .ltx_figure, figure.ltx_table');
    if (figure && !el.matches('figcaption')) return true;
    // 整块公式
    if (el.querySelector('math[display="block"]')) return true;
    // 表格单元格：默认跳过；论文表格也跳过
    if (el.tagName === 'TD' || el.tagName === 'TH') {
      if (!state.settings.translateTables) return true;
      if (el.closest('table.ltx_tabular, .ltx_tabular')) return true;
      if (el.querySelector(MATH_SELECTOR)) return true;
    }
    return false;
  }

  function hasLayout(el) {
    if (!el.getClientRects().length) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    return true;
  }

  function extractBlocks() {
    const blocks = [];
    const seenTexts = new Set();
    const maxBlocks = Math.max(1, Number(state.settings.maxBlocks) || 300);
    const nodes = document.querySelectorAll(BLOCK_SELECTOR);

    for (const el of nodes) {
      if (blocks.length >= maxBlocks) break;
      if (el.hasAttribute('data-ctx-done')) continue;
      if (shouldSkip(el)) continue;
      const toc = isToc(el);
      // 目录条目常带嵌套子列表：只取它自己那一行链接的文字
      let block = null;
      if (toc) {
        const anchor = el.querySelector(':scope > a');
        const source = anchor || el;
        const built = buildBlock(source);
        block = { text: built.text, maths: built.maths };
      } else {
        // 只处理最细粒度：内部还有候选块的交给内部
        if (el.querySelector(BLOCK_SELECTOR)) continue;
        block = buildBlock(el);
      }
      // 目录即使当前是折叠/隐藏的也先收进来，展开后可以直接翻
      if (!toc && !hasLayout(el)) continue;
      if (!block.text || block.text.length > 12000) continue;
      const plain = block.text.replace(/⟦MATH\d+⟧/g, ' ').replace(/\s+/g, ' ').trim();
      if (!meaningful(plain)) continue;
      // 按「标签 + 文本」去重：目录条目和正文标题常是同一句话，不能互相顶掉
      const key = el.tagName + '|' + (toc ? 'toc|' : '') + block.text;
      if (seenTexts.has(key)) continue;

      seenTexts.add(key);
      blocks.push({ id: blocks.length + 1, el, text: block.text, maths: block.maths, toc });
    }
    return blocks;
  }

  /* ---------------- 上下文分析 ---------------- */
  function sanitizeContext(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const ctx = {};
    for (const key of ['topic', 'style', 'domain', 'notes']) {
      if (typeof raw[key] === 'string' && raw[key].trim()) {
        ctx[key] = raw[key].trim().slice(0, 300);
      }
    }
    if (Array.isArray(raw.terms)) {
      ctx.terms = raw.terms
        .filter((t) => t && typeof t.src === 'string' && t.src.trim())
        .slice(0, 30)
        .map((t) => ({
          src: t.src.trim().slice(0, 100),
          dst: typeof t.dst === 'string' ? t.dst.trim().slice(0, 100) : ''
        }));
    }
    return Object.keys(ctx).length ? ctx : null;
  }

  async function analyzeContext(blocks) {
    const title = (document.title || '').trim();
    let body = blocks
      .slice(0, 60)
      .map((b) => b.text)
      .join('\n');
    if (body.length > 3000) body = body.slice(0, 3000);

    const prompt = `你是一名资深翻译。请先通读下面的文章开头，为后续分段翻译建立上下文参考。

分析并输出：
1. topic：一句话概括文章主题
2. style：文体，如新闻报道 / 技术文档 / 学术论文 / 小说 / 博客 / 口语
3. domain：所属领域
4. terms：文中关键专有名词、品牌、缩写、术语（5~15 个），给出建议译名
5. notes：翻译时容易出错的点（双关、缩写歧义、文化背景、语气）

文章标题：${title || '（无）'}
文章内容（截取）：
"""${body}"""

只输出 JSON 对象，不要任何解释，格式：
{"topic":"","style":"","domain":"","terms":[{"src":"","dst":""}],"notes":""}`;

    const content = await sendChat(
      [
        { role: 'system', content: '你只输出合法 JSON，不输出其他内容。' },
        { role: 'user', content: prompt }
      ],
      { temperature: 0.2, maxTokens: state.thinking === 'on' ? 1600 : 800, thinking: state.thinking }
    );
    return sanitizeContext(parseJSON(content));
  }

  /* ---------------- 翻译请求 ---------------- */
  function buildSystemPrompt(context) {
    const lang = state.settings.targetLang || '中文（简体）';
    const lines = [
      `你是专业翻译引擎。把用户消息 JSON 中 blocks 数组里每个 text 翻译成${lang}。`,
      '要求：',
      '1. 结合全文语境，术语、人名、品牌、缩写前后统一；',
      '2. 贴合原文文体与语气，避免逐字直译和翻译腔；',
      '3. 文本中形如 ⟦MATH1⟧ 的占位符代表数学公式，必须原样保留在对应位置，不要翻译、改写或删除；',
      '4. 代码、URL、公式、占位符原样保留，不增删信息；',
      '5. 译文只对应原文，不解释、不加引号或前缀。',
      '只输出一个 JSON 对象：{"translations":{"<block id>":"<译文>"}}。',
      '键必须与输入 blocks 的 id 一一对应，不要输出任何其他内容。'
    ];
    if (context && Object.keys(context).length) {
      lines.push('全文语境参考（用于统一术语与语气）：' + JSON.stringify(context));
    }
    return lines.join('\n');
  }

  function makeBatches(blocks) {
    let maxBlocks = Math.max(1, Number(state.settings.batchSize) || 12);
    let maxChars = Math.max(500, Number(state.settings.maxCharsPerBatch) || 3500);
    // 思考模式的推理也会占用输出预算，批次小一点可以显著降低 JSON 被截断的概率
    if (state.thinking === 'on') {
      maxBlocks = Math.min(maxBlocks, 8);
      maxChars = Math.min(maxChars, 2500);
    }
    const batches = [];
    let current = [];
    let chars = 0;
    for (const block of blocks) {
      if (current.length && (current.length >= maxBlocks || chars + block.text.length > maxChars)) {
        batches.push(current);
        current = [];
        chars = 0;
      }
      current.push(block);
      chars += block.text.length;
    }
    if (current.length) batches.push(current);
    return batches;
  }

  async function translateBatch(batch, context) {
    const payload = {
      target_language: state.settings.targetLang || '中文（简体）',
      blocks: batch.map((b) => ({ id: b.id, text: b.text }))
    };
    const messages = [
      { role: 'system', content: buildSystemPrompt(context) },
      { role: 'user', content: JSON.stringify(payload) }
    ];

    let content;
    try {
      content = await sendChat(messages, { temperature: 0.3, maxTokens: state.thinking === 'on' ? 16384 : 8192, thinking: state.thinking });
    } catch (err) {
      await sleep(900);
      content = await sendChat(messages, { temperature: 0.3, maxTokens: state.thinking === 'on' ? 16384 : 8192, thinking: state.thinking });
    }

    let data;
    try {
      data = parseJSON(content);
    } catch (err) {
      await sleep(500);
      data = parseJSON(await sendChat(messages, { temperature: 0.2, maxTokens: state.thinking === 'on' ? 16384 : 8192, thinking: state.thinking }));
    }

    let map = null;
    if (Array.isArray(data.translations)) {
      map = {};
      for (const item of data.translations) {
        if (item && item.id != null) {
          map[String(item.id)] = item.text != null ? item.text : item.translation;
        }
      }
    } else if (data.translations && typeof data.translations === 'object') {
      map = data.translations;
    } else if (typeof data === 'object' && data !== null) {
      map = data;
    }
    if (!map) throw new Error('模型返回格式无法识别');
    return map;
  }

  // 批次失败（接口报错 / JSON 截断 / 超时）时把批次对半拆开重试，
  // 避免一个坏批次把十几段正文一起丢掉。
  async function translateBatchRobust(batch, depth = 0) {
    try {
      return await translateBatch(batch, state.context);
    } catch (err) {
      if (batch.length <= 1 || depth >= 3) throw err;
      const mid = Math.ceil(batch.length / 2);
      await sleep(250);
      const [left, right] = await Promise.all([
        translateBatchRobust(batch.slice(0, mid), depth + 1),
        translateBatchRobust(batch.slice(mid), depth + 1)
      ]);
      return { ...left, ...right };
    }
  }

  function translationText(map, block) {
    const raw = map[String(block.id)] != null ? map[String(block.id)] : map[block.id];
    return raw == null ? '' : String(raw).trim();
  }

  async function retryMissing(batch, map) {
    const missing = batch.filter((block) => !translationText(map, block));
    if (!missing.length) return;
    try {
      const extra = await translateBatchRobust(missing, 2);
      Object.assign(map, extra);
    } catch (err) {
      console.warn('[语境翻译] 补翻失败：', err && err.message ? err.message : err);
    }
  }

  /* ---------------- 渲染 ---------------- */
  const MATH_TOKEN_RE = /⟦MATH(\d+)⟧/g;

  function setTranslationContent(host, translated, maths) {
    host.textContent = '';
    const list = maths || [];
    if (!list.length) {
      host.textContent = translated;
      return;
    }
    const used = new Set();
    let last = 0;
    let match;
    MATH_TOKEN_RE.lastIndex = 0;
    while ((match = MATH_TOKEN_RE.exec(translated)) !== null) {
      if (match.index > last) {
        host.appendChild(document.createTextNode(translated.slice(last, match.index)));
      }
      const index = Number(match[1]) - 1;
      const mathNode = list[index];
      if (mathNode) {
        host.appendChild(mathNode.cloneNode(true));
        used.add(index);
      }
      last = MATH_TOKEN_RE.lastIndex;
    }
    if (last < translated.length) {
      host.appendChild(document.createTextNode(translated.slice(last)));
    }
    // 模型漏掉占位符时，把公式补在末尾，至少不丢信息
    list.forEach((mathNode, index) => {
      if (used.has(index)) return;
      host.appendChild(document.createTextNode(' '));
      host.appendChild(mathNode.cloneNode(true));
    });
  }

  function copySafeClasses(el) {
    return Array.from(el.classList)
      .filter((name) => !name.startsWith('ctx-'))
      .join(' ');
  }

  function createTranslationHost(el) {
    const tag = el.tagName;
    if (tag === 'LI') {
      const host = document.createElement('li');
      host.className = ((copySafeClasses(el) || '') + ' ctx-trans ctx-trans-li').trim();
      el.after(host);
      return host;
    }
    if (tag === 'TD' || tag === 'TH') {
      const host = document.createElement('div');
      host.className = 'ctx-trans ctx-trans-cell';
      el.appendChild(host);
      return host;
    }
    if (/^H[1-6]$/.test(tag)) {
      // 用同样的标题标签，覆盖原文时能继承标题样式；双语模式下用 CSS 缩小
      const host = document.createElement(tag.toLowerCase());
      host.className = ((copySafeClasses(el) || '') + ' ctx-trans ctx-trans-heading').trim();
      el.after(host);
      return host;
    }
    if (tag === 'FIGCAPTION') {
      const host = document.createElement('figcaption');
      host.className = ((copySafeClasses(el) || '') + ' ctx-trans').trim();
      el.after(host);
      return host;
    }
    const host = document.createElement(RENDER_TAGS.has(tag) ? tag.toLowerCase() : 'p');
    host.className = ((copySafeClasses(el) || '') + ' ctx-trans').trim();
    el.after(host);
    return host;
  }

  function renderTranslation(block, translation) {
    const el = block.el;
    if (!el || el.dataset.ctxDone === '1') return false;
    const text = String(translation).trim();
    el.classList.remove('ctx-pending');

    // 目录条目：把原链接文字包进 .ctx-orig，再把译文放进链接内，
    // 覆盖模式只显示译文、链接仍可点；双语模式显示原文 + 下一行译文
    if (block.toc) {
      const anchor = el.querySelector(':scope > a');
      if (anchor) {
        const orig = document.createElement('span');
        orig.className = 'ctx-orig';
        while (anchor.firstChild) orig.appendChild(anchor.firstChild);
        anchor.appendChild(orig);

        const host = document.createElement('span');
        host.className = 'ctx-trans ctx-trans-toc';
        setTranslationContent(host, text, block.maths);
        host.setAttribute('data-ctx-translation', '1');
        anchor.appendChild(host);
      } else {
        const host = document.createElement('div');
        host.className = 'ctx-trans ctx-trans-toc';
        setTranslationContent(host, text, block.maths);
        host.setAttribute('data-ctx-translation', '1');
        el.appendChild(host);
      }
      el.dataset.ctxDone = '1';
      return true;
    }

    const host = createTranslationHost(el);
    setTranslationContent(host, text, block.maths);
    host.setAttribute('data-ctx-translation', '1');
    // 表格单元格里的译文在单元格内部，不能把整个单元格隐藏掉
    if (el.tagName !== 'TD' && el.tagName !== 'TH') {
      el.classList.add('ctx-orig');
      if (/^H[1-6]$/.test(el.tagName)) el.classList.add('ctx-orig-heading');
    }
    el.dataset.ctxDone = '1';
    return true;
  }

  function applyDisplayClass() {
    const hidden = document.documentElement.classList.contains('ctx-trans-hidden');
    const bodyReplace = state.settings.display === 'replace';
    const headingMode = state.settings.headingDisplay || 'follow';
    const headingReplace = headingMode === 'follow' ? bodyReplace : headingMode === 'replace';
    document.documentElement.classList.toggle('ctx-replace', bodyReplace && !hidden);
    document.documentElement.classList.toggle('ctx-heading-replace', headingReplace && !hidden);
  }

  function clearPending() {
    document.querySelectorAll('.ctx-pending').forEach((el) => el.classList.remove('ctx-pending'));
  }

  // 旧版本（没有覆盖模式）留下的译文：原文没有 .ctx-orig 标记。
  // 检测到就清掉重翻，避免新旧两种样式混在一页里。
  function hasLegacyTranslations() {
    const nodes = document.querySelectorAll('.ctx-trans');
    if (!nodes.length) return false;
    for (const node of nodes) {
      if (node.classList.contains('ctx-trans-toc')) {
        const anchor = node.closest('a');
        if (!anchor || !anchor.querySelector('.ctx-orig')) return true;
        continue;
      }
      if (node.classList.contains('ctx-trans-cell')) continue; // 单元格是追加式，不判断
      const prev = node.previousElementSibling;
      if (!prev || !prev.classList.contains('ctx-orig')) return true;
    }
    return false;
  }

  function removeTranslations() {
    detachFollow();
    clearExplain();
    document.querySelectorAll('.ctx-trans').forEach((node) => node.remove());
    document.querySelectorAll('[data-ctx-done="1"]').forEach((el) => {
      delete el.dataset.ctxDone;
    });
    document.querySelectorAll('.ctx-orig, .ctx-pending').forEach((el) => {
      el.classList.remove('ctx-orig', 'ctx-pending');
    });
    document.documentElement.classList.remove('ctx-trans-hidden');
    state.blocks = [];
    state.pending = [];
    state.total = 0;
    state.done = 0;
    state.failed = 0;
    state.context = null;
  }

  /* ---------------- 概念解释（中译中） ---------------- */
  // 翻译完成后额外请求一次：让模型找出译文里难懂的概念，生成一张小卡片。
  // 只有点段落末尾的 💡 浮标才展开，避免打断阅读。
  const EXPLAIN_MAX_BLOCKS = 20;
  const EXPLAIN_MAX_PER_BLOCK = 2;
  const EXPLAIN_CHUNK_BLOCKS = 4;
  const EXPLAIN_CHUNK_CHARS = 2200;
  const EXPLAIN_CARD_WIDTH = 480;

  let explainCard = null;
  let explainBadgeActive = null;

  function translationHost(el) {
    if (!el) return null;
    const next = el.nextElementSibling;
    if (next && next.classList.contains('ctx-trans')) return next;
    const inner = el.querySelector(':scope > .ctx-trans');
    if (inner) return inner;
    return null;
  }

  function closeExplainCard() {
    if (explainCard) {
      explainCard.remove();
      explainCard = null;
    }
    if (explainBadgeActive) {
      explainBadgeActive.classList.remove('ctx-explain-badge-active');
      explainBadgeActive = null;
    }
  }

  function positionExplainCard(card, rect) {
    const margin = 12;
    const width = Math.min(EXPLAIN_CARD_WIDTH, window.innerWidth - margin * 2);
    card.style.width = width + 'px';
    let left = Math.min(Math.max(rect.left, margin), Math.max(margin, window.innerWidth - width - margin));
    let top = rect.bottom + 8;
    card.style.left = left + 'px';
    card.style.top = top + 'px';
    const height = card.offsetHeight;
    if (top + height > window.innerHeight - margin) {
      const above = rect.top - height - 8;
      top = above >= margin ? above : Math.max(margin, window.innerHeight - height - margin);
      card.style.top = top + 'px';
    }
  }

  function appendExplainSection(parent, className, label, text) {
    if (!text) return;
    const section = document.createElement('div');
    section.className = 'ctx-explain-section ' + className;
    const labelEl = document.createElement('div');
    labelEl.className = 'ctx-explain-label';
    labelEl.textContent = label;
    const body = document.createElement('p');
    body.className = 'ctx-explain-body';
    body.textContent = text;
    section.appendChild(labelEl);
    section.appendChild(body);
    parent.appendChild(section);
  }

  function appendExplainItem(list, concept) {
    const item = document.createElement('div');
    item.className = 'ctx-explain-item';

    const termRow = document.createElement('div');
    termRow.className = 'ctx-explain-term';
    const term = document.createElement('span');
    term.className = 'ctx-explain-term-text';
    term.textContent = concept.term;
    termRow.appendChild(term);
    if (concept.kind) {
      const kind = document.createElement('span');
      kind.className = 'ctx-explain-kind';
      kind.textContent = concept.kind;
      termRow.appendChild(kind);
    }
    item.appendChild(termRow);

    if (concept.full) {
      const full = document.createElement('p');
      full.className = 'ctx-explain-full';
      full.textContent = concept.full;
      item.appendChild(full);
    }

    if (concept.short) {
      const lead = document.createElement('div');
      lead.className = 'ctx-explain-lead';
      const leadLabel = document.createElement('div');
      leadLabel.className = 'ctx-explain-label';
      leadLabel.textContent = '一句话';
      const short = document.createElement('p');
      short.className = 'ctx-explain-short';
      short.textContent = concept.short;
      lead.appendChild(leadLabel);
      lead.appendChild(short);
      item.appendChild(lead);
    }

    appendExplainSection(item, 'ctx-explain-analogy', '打个比方', concept.analogy);
    appendExplainSection(item, 'ctx-explain-role', '在这篇论文里', concept.role);
    appendExplainSection(item, 'ctx-explain-detail', '拆开说', concept.explanation);
    appendExplainSection(item, 'ctx-explain-misconception', '容易误会', concept.misconception);
    appendExplainSection(item, 'ctx-explain-example', '一个例子', concept.example);

    const actions = document.createElement('div');
    actions.className = 'ctx-explain-actions';
    const simplify = document.createElement('button');
    simplify.type = 'button';
    simplify.className = 'ctx-explain-simplify';
    simplify.textContent = '还是不懂？再简单点';
    simplify.title = '会再请求一次 AI，换一种更通俗的讲法';
    const simplifyState = document.createElement('span');
    simplifyState.className = 'ctx-explain-simplify-state';
    simplifyState.setAttribute('aria-live', 'polite');
    simplify.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void simplifyConcept(concept, item, simplify, simplifyState);
    });
    actions.appendChild(simplify);
    actions.appendChild(simplifyState);
    item.appendChild(actions);

    list.appendChild(item);
  }

  function appendSimplerContent(item, simpler) {
    const box = document.createElement('div');
    box.className = 'ctx-explain-simpler';
    const label = document.createElement('div');
    label.className = 'ctx-explain-simpler-label';
    label.textContent = '换个更简单的说法';
    box.appendChild(label);
    if (simpler.short) {
      const short = document.createElement('p');
      short.className = 'ctx-explain-short ctx-explain-simpler-short';
      short.textContent = simpler.short;
      box.appendChild(short);
    }
    appendExplainSection(box, 'ctx-explain-analogy', '再打个比方', simpler.analogy);
    appendExplainSection(box, 'ctx-explain-detail', '掰开揉碎', simpler.explanation);
    appendExplainSection(box, 'ctx-explain-example', '一个例子', simpler.example);
    item.appendChild(box);
    return box;
  }

  function refreshExplainPosition() {
    if (!explainCard || !explainBadgeActive || !explainBadgeActive.isConnected) return;
    positionExplainCard(explainCard, explainBadgeActive.getBoundingClientRect());
  }

  async function simplifyConcept(concept, item, button, statusEl) {
    if (button.disabled) return;
    const gen = state.explainGen;
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = '正在换一种说法…';
    statusEl.textContent = '';
    try {
      const content = await sendChat(
        [
          {
            role: 'system',
            content: [
              '你是耐心的论文讲解助手。读者完全没学过这个领域，上一版解释他仍然没看懂。',
              '请只针对同一个概念重讲一次，必须比上一版更具体、更生活化：',
              '1. 不要重复上一版的句子和类比，换一个日常场景；',
              '2. 把机制拆成 2~3 个连续动作，每一步只说一件事；',
              '3. 禁止使用没有当场解释的术语；遇到缩写先写全称；',
              '4. short 25 字内，analogy 60 字内，explanation 120~260 字，example 80 字内。',
              '只输出 JSON：{"short":"","analogy":"","explanation":"","example":""}。'
            ].join('\n')
          },
          {
            role: 'user',
            content: JSON.stringify({
              term: concept.term,
              full: concept.full || '',
              kind: concept.kind,
              previous: {
                short: concept.short,
                analogy: concept.analogy,
                explanation: concept.explanation,
                example: concept.example
              },
              paragraph: String(concept.context || '').slice(0, 1200)
            })
          }
        ],
        { purpose: 'explainSimpler', temperature: 0.5, maxTokens: 1800, jsonMode: true, thinking: 'off' }
      );
      if (gen !== state.explainGen || !item.isConnected) return;
      const simpler = sanitizeSimpler(parseJSON(content));
      if (!simpler.explanation) throw new Error('没有拿到新的解释');
      const box = appendSimplerContent(item, simpler);
      button.remove();
      statusEl.remove();
      refreshExplainPosition();
      if (explainCard && box) {
        const cardRect = explainCard.getBoundingClientRect();
        const boxRect = box.getBoundingClientRect();
        explainCard.scrollTop = Math.max(0, explainCard.scrollTop + boxRect.top - cardRect.top - 8);
      }
    } catch (err) {
      if (gen !== state.explainGen || !item.isConnected) return;
      button.disabled = false;
      button.textContent = originalText;
      statusEl.textContent = '没换成功：' + (err && err.message ? err.message : String(err));
    }
  }

  function openExplainCard(badge, concepts) {
    closeExplainCard();
    const card = document.createElement('div');
    card.className = 'ctx-ui ctx-explain-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', '概念解释');

    const head = document.createElement('div');
    head.className = 'ctx-explain-head';
    const heading = document.createElement('div');
    heading.className = 'ctx-explain-heading';
    const title = document.createElement('span');
    title.className = 'ctx-explain-title';
    title.textContent = '概念解释 · ' + concepts.length;
    const sub = document.createElement('span');
    sub.className = 'ctx-explain-sub';
    sub.textContent = '给完全没学过这个领域的人';
    heading.appendChild(title);
    heading.appendChild(sub);
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ctx-explain-close';
    close.setAttribute('aria-label', '关闭');
    close.textContent = '×';
    close.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeExplainCard();
    });
    head.appendChild(heading);
    head.appendChild(close);
    card.appendChild(head);

    const list = document.createElement('div');
    list.className = 'ctx-explain-list';
    concepts.forEach((concept) => appendExplainItem(list, concept));
    card.appendChild(list);

    const foot = document.createElement('div');
    foot.className = 'ctx-explain-foot';
    foot.textContent = 'AI 通俗讲解，仅辅助理解；关键结论请回看原文或 PDF';
    card.appendChild(foot);

    card.addEventListener('mousedown', (e) => e.stopPropagation());
    (document.body || document.documentElement).appendChild(card);
    explainCard = card;
    explainBadgeActive = badge;
    badge.classList.add('ctx-explain-badge-active');
    positionExplainCard(card, badge.getBoundingClientRect());
  }

  function attachExplainBadge(block, concepts) {
    const host = translationHost(block.el);
    if (!host || !host.isConnected || !concepts.length) return;
    const old = host.querySelector('.ctx-explain-badge');
    if (old) old.remove();
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'ctx-explain-badge ctx-ui';
    badge.title = '有 ' + concepts.length + ' 个词可能看不懂，点开看大白话讲解';
    badge.setAttribute('aria-label', '查看 ' + concepts.length + ' 个概念的通俗解释');
    badge.textContent = '💡 ' + concepts.length;
    badge.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    badge.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openExplainCard(badge, concepts);
    });
    host.appendChild(badge);
    block.el.dataset.ctxExplained = '1';
    delete block.el.dataset.ctxExplainQueued;
  }

  function explainTextField(value, max) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
  }

  // 把模型返回的概念按段落分组；过滤空字段、每段最多 2 个、去重
  function sanitizeConcepts(data, chunk) {
    const list =
      data && Array.isArray(data.concepts)
        ? data.concepts
        : data && Array.isArray(data.explanations)
          ? data.explanations
          : [];
    const byId = new Map(chunk.map((item, index) => [String(index + 1), item]));
    const groups = new Map();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const block = byId.get(String(item.id));
      if (!block) continue;
      const term = explainTextField(item.term, 80);
      const explanation = explainTextField(item.explanation || item.detail || '', 1200);
      if (!term || explanation.length < 15) continue;
      let group = groups.get(block.el);
      if (!group) {
        const translated = normalizeText(translationHost(block.el)) || block.text;
        group = { block, concepts: [], terms: new Set(), context: translated.slice(0, 1200) };
        groups.set(block.el, group);
      }
      if (group.concepts.length >= EXPLAIN_MAX_PER_BLOCK) continue;
      if (group.context && !group.context.toLowerCase().includes(term.toLowerCase())) continue;
      const key = term.toLowerCase();
      if (group.terms.has(key)) continue;
      group.terms.add(key);
      const full = explainTextField(item.full, 120);
      group.concepts.push({
        term,
        kind: explainTextField(item.kind, 12) || '概念',
        full: full && full.toLowerCase() !== term.toLowerCase() ? full : '',
        short: explainTextField(item.short || item.gloss || '', 160),
        analogy: explainTextField(item.analogy, 240),
        role: explainTextField(item.role, 240),
        explanation,
        misconception: explainTextField(item.misconception, 240),
        example: explainTextField(item.example, 240),
        context: group.context
      });
    }
    return Array.from(groups.values());
  }

  function sanitizeSimpler(data) {
    return {
      short: explainTextField(data && data.short, 160),
      analogy: explainTextField(data && data.analogy, 240),
      explanation: explainTextField(data && (data.explanation || data.detail), 1000),
      example: explainTextField(data && data.example, 240)
    };
  }

  async function explainChunk(chunk, gen) {
    const payload = { blocks: chunk.map((item, index) => ({ id: index + 1, text: item.text })) };
    const title = (document.title || '').trim();
    const ctx = state.context || {};
    const topic = [ctx.topic, ctx.domain].filter(Boolean).join(' · ');
    const lines = [
      '你是耐心的论文讲解助手，专门把论文里的“行话”讲成大白话。',
      '读者是聪明但零基础的门外汉：有生活常识，没学过这个细分领域；不认识缩写，看到统计、数学名词和作者自造的说法就容易卡住。',
      '你的目标不是写百科词条，而是帮他在当前这段话里真正读懂。',
      '要求：',
      '1. 每段最多挑 2 个最挡路的词，优先缩写、领域术语、统计/数学概念、作者自造词；日常词（模型、训练、数据、方法、结果、实验）不要解释。',
      '2. term 必须逐字出现在该段译文中，保持原样；如果它是缩写，term 写缩写本身。',
      '3. short：一句大白话，25 字以内，完全不用行话，不要用“是指/指的是”开头。',
      '4. analogy：一个具体的生活类比（做饭、考试、体检、快递、排队等），60 字以内，让读者先有画面。',
      '5. role：放回这篇论文——作者为什么需要它、它帮作者回答什么问题，80 字以内。',
      '6. explanation：140~280 字，至少 4 句话，按三步讲：它解决什么问题 → 怎么运作（拆成 2~3 个动作）→ 它和相近概念的区别。每句尽量短，不许用术语解释术语；必须用的词要当场用括号解释。不要压缩成一句百科定义。',
      '7. role 和 misconception 也要说人话：第一次出现的领域词，紧跟一句括号里的白话解释。',
      '8. 如果概念涉及公式或数学符号，先用一句话说清公式在算什么，再逐个解释符号；不要把公式直接丢给读者。',
      '9. misconception：外行最常见的误解，或“它不是什么”，80 字以内；没有就返回空字符串。',
      '10. full：缩写或英文术语写成“英文全称（中文）”，例如 “latent variable（潜在变量）”；没有就返回空字符串。',
      '11. example：一个具体、能验证的例子，80 字以内；没有就返回空字符串。',
      '12. 没有需要解释的内容就返回空数组。',
      '只输出 JSON：{"concepts":[{"id":1,"term":"","kind":"术语|缩写|概念|表达","full":"","short":"","analogy":"","role":"","explanation":"","misconception":"","example":""}]}',
      'id 必须与输入 blocks 的 id 对应。'
    ];
    if (title) lines.push('文章标题：' + title);
    if (topic) lines.push('文章主题：' + topic);
    const content = await sendChat(
      [
        { role: 'system', content: lines.join('\n') },
        { role: 'user', content: JSON.stringify(payload) }
      ],
      { purpose: 'explain', temperature: 0.3, maxTokens: 4000, jsonMode: true, thinking: 'off' }
    );
    if (gen !== state.explainGen) return;
    const groups = sanitizeConcepts(parseJSON(content), chunk);
    for (const group of groups) {
      if (gen !== state.explainGen) return;
      attachExplainBadge(group.block, group.concepts);
    }
  }

  async function explainChunkRobust(chunk, gen, depth = 0) {
    try {
      await explainChunk(chunk, gen);
    } catch (err) {
      if (chunk.length > 1 && depth < 2) {
        const mid = Math.ceil(chunk.length / 2);
        await explainChunkRobust(chunk.slice(0, mid), gen, depth + 1);
        await explainChunkRobust(chunk.slice(mid), gen, depth + 1);
        return;
      }
      throw err;
    }
  }

  function enqueueExplain(candidates) {
    if (!candidates.length) return;
    state.explainQueue.push(...candidates);
    void runExplainQueue();
  }

  // 串行执行解释请求，避免和翻译请求抢并发
  async function runExplainQueue() {
    if (state.explaining) return;
    state.explaining = true;
    const gen = state.explainGen;
    try {
      while (state.explainQueue.length && gen === state.explainGen && !state.abort) {
        const chunk = [];
        let chars = 0;
        while (state.explainQueue.length && chunk.length < EXPLAIN_CHUNK_BLOCKS) {
          const next = state.explainQueue[0];
          if (chunk.length && chars + next.text.length > EXPLAIN_CHUNK_CHARS) break;
          chunk.push(state.explainQueue.shift());
          chars += next.text.length;
        }
        if (!chunk.length) break;
        try {
          await explainChunkRobust(chunk, gen);
          state.explainCount += chunk.length;
        } catch (err) {
          chunk.forEach((item) => {
            delete item.el.dataset.ctxExplainQueued;
          });
          console.warn('[语境翻译] 概念解释失败：', err && err.message ? err.message : err);
        }
        if (state.explainCount >= EXPLAIN_MAX_BLOCKS) {
          state.explainQueue = [];
          break;
        }
      }
    } finally {
      state.explaining = false;
      if (state.explainQueue.length) void runExplainQueue();
    }
  }

  // 扫描译文块，挑出还没解释过的段落；浮标只挂在译文末尾。
  function collectExplainCandidates(elements, limit) {
    const candidates = [];
    for (const el of elements) {
      if (candidates.length >= limit) break;
      if (!el || !el.isConnected || !el.closest) continue;
      if (el.closest('.ctx-ui')) continue;
      if (/^H[1-6]$/.test(el.tagName)) continue;
      if (el.dataset.ctxExplained === '1' || el.dataset.ctxExplainQueued === '1') continue;
      const host = translationHost(el);
      if (!host) continue;
      const text = normalizeText(host);
      if (text.length < 30 || text.length > 1500 || !meaningful(text)) continue;
      el.dataset.ctxExplainQueued = '1';
      candidates.push({ el, text });
    }
    return candidates;
  }

  function maybeExplain(blocks) {
    if (state.settings.explainEnabled === false) return;
    if (state.explainCount + state.explainQueue.length >= EXPLAIN_MAX_BLOCKS) return;
    const elements = blocks.filter((block) => block && block.el && !block.toc).map((block) => block.el);
    enqueueExplain(collectExplainCandidates(elements, 6));
  }

  // 手动打开概念解释（例如翻译完成后才打开开关）：扫描页面上已有的译文
  function explainTranslated() {
    state.explainCount = 0;
    const elements = Array.from(document.querySelectorAll('[data-ctx-done="1"]'));
    const candidates = collectExplainCandidates(elements, 12);
    enqueueExplain(candidates);
    return { ok: true, queued: candidates.length };
  }

  function clearExplain() {
    state.explainGen += 1;
    state.explainQueue = [];
    state.explaining = false;
    state.explainCount = 0;
    closeExplainCard();
    document.querySelectorAll('.ctx-explain-badge').forEach((node) => node.remove());
    document.querySelectorAll('.ctx-explain-card').forEach((node) => node.remove());
    document.querySelectorAll('[data-ctx-explained]').forEach((el) => {
      delete el.dataset.ctxExplained;
    });
    document.querySelectorAll('[data-ctx-explain-queued]').forEach((el) => {
      delete el.dataset.ctxExplainQueued;
    });
  }

  // 点卡片或浮标以外的地方、按 Esc、页面滚动时关闭卡片
  document.addEventListener(
    'mousedown',
    (e) => {
      if (!explainCard) return;
      const target = e.target;
      if (target && target.closest && target.closest('.ctx-explain-card, .ctx-explain-badge')) return;
      closeExplainCard();
    },
    true
  );

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && explainCard) closeExplainCard();
    },
    true
  );

  window.addEventListener(
    'scroll',
    () => {
      if (explainCard) closeExplainCard();
    },
    { passive: true }
  );

  async function runPool(tasks, concurrency) {
    let next = 0;
    const workers = new Array(Math.min(concurrency, tasks.length)).fill(0).map(async () => {
      while (true) {
        if (state.abort) return;
        const index = next++;
        if (index >= tasks.length) return;
        await tasks[index]();
      }
    });
    await Promise.all(workers);
  }

  async function translateBlocks(blocks) {
    if (!blocks.length) return;
    // 每轮翻译（首屏 / 滚动补翻）重新给概念解释留出额度
    state.explainCount = 0;
    state.total += blocks.length;
    if (state.settings.animation !== false) {
      blocks.forEach((block) => block.el.classList.add('ctx-pending'));
    }
    const batches = makeBatches(blocks);
    const tasks = batches.map((batch) => async () => {
      const rendered = [];
      if (state.abort) {
        batch.forEach((block) => block.el.classList.remove('ctx-pending'));
        return;
      }
      try {
        const map = await translateBatchRobust(batch, 0);
        await retryMissing(batch, map);
        if (state.abort) {
          batch.forEach((block) => block.el.classList.remove('ctx-pending'));
          return;
        }
        for (const block of batch) {
          const text = translationText(map, block);
          if (text && renderTranslation(block, text)) {
            state.done += 1;
            rendered.push(block);
          } else {
            block.el.classList.remove('ctx-pending');
            state.failed += 1;
            console.warn('[语境翻译] 段落失败：', block.el.tagName, block.text.slice(0, 60));
          }
        }
        // 概念解释单独排队请求，不阻塞翻译进度
        if (rendered.length) maybeExplain(rendered);
      } catch (err) {
        batch.forEach((block) => block.el.classList.remove('ctx-pending'));
        state.failed += batch.length;
        console.warn('[语境翻译] 批次失败：', err && err.message ? err.message : err);
      }
      if (!state.abort) {
        showHud(`翻译中 ${state.done + state.failed}/${state.total}…`);
      }
    });
    await runPool(tasks, Math.max(1, Math.min(4, Number(state.settings.concurrency) || 2)));
  }

  /* ---------------- 滚动继续翻译 ---------------- */
  // 跟随翻译时的可见判定：除了当前视口，也允许补翻视口上方一屏内被快速滚动跳过的段落
  function followCandidate(el) {
    const rect = el.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return false;
    return rect.bottom >= -window.innerHeight && rect.top <= window.innerHeight + 250;
  }

  function takeVisiblePending() {
    const visible = [];
    const rest = [];
    for (const block of state.pending) {
      if (followCandidate(block.el)) visible.push(block);
      else rest.push(block);
    }
    state.pending = rest;
    return visible;
  }

  function attachFollow() {
    detachFollow();
    if (!state.pending.length) return;
    state.following = true;
    state.scrollHandler = () => {
      clearTimeout(state.scrollTimer);
      state.scrollTimer = setTimeout(() => {
        if (state.running) {
          // 翻译过程中滚动过：先记下来，等当前批次结束后立刻补翻
          state.followAgain = true;
          return;
        }
        void followTick();
      }, 450);
    };
    state.clickHandler = () => {
      // 点击可能展开目录 / 切换内容，稍等布局稳定后补翻
      setTimeout(() => {
        if (state.running) {
          state.followAgain = true;
          return;
        }
        void followTick();
      }, 450);
    };
    window.addEventListener('scroll', state.scrollHandler, { passive: true });
    window.addEventListener('resize', state.scrollHandler, { passive: true });
    // 有些站点正文在内部滚动容器里，捕获阶段监听能收到这些滚动
    document.addEventListener('scroll', state.scrollHandler, { capture: true, passive: true });
    document.addEventListener('click', state.clickHandler, true);
  }

  function detachFollow() {
    if (state.scrollHandler) {
      window.removeEventListener('scroll', state.scrollHandler);
      window.removeEventListener('resize', state.scrollHandler);
      document.removeEventListener('scroll', state.scrollHandler, true);
      state.scrollHandler = null;
    }
    if (state.clickHandler) {
      document.removeEventListener('click', state.clickHandler, true);
      state.clickHandler = null;
    }
    clearTimeout(state.scrollTimer);
    state.scrollTimer = null;
    state.following = false;
    state.followAgain = false;
  }

  async function followTick() {
    if (!state.following || state.abort) return;
    if (state.running) {
      state.followAgain = true;
      return;
    }
    const visible = takeVisiblePending();
    if (!visible.length) return;
    state.running = true;
    try {
      await translateBlocks(visible);
    } finally {
      state.running = false;
    }
    if (state.abort) return;
    if (state.followAgain) {
      state.followAgain = false;
      setTimeout(() => {
        void followTick();
      }, 80);
    }
    if (state.pending.length) {
      showHud(
        `已翻译 ${state.done} 段${state.failed ? `，失败 ${state.failed} 段` : ''} · 滚动继续翻译`,
        state.failed ? { error: true, autoHide: 6000 } : { autoHide: 2500 }
      );
    } else {
      detachFollow();
      showHud(`翻译完成：${state.done} 段${state.failed ? `，失败 ${state.failed} 段` : ''}`, {
        autoHide: 4000,
        error: state.failed > 0
      });
    }
  }

  /* ---------------- 主流程 ---------------- */
  async function startTranslate(options = {}) {
    if (state.running) return { ok: false, error: '正在翻译中，请稍候' };

    await readSettings();
    if (options.mode === 'fast') {
      // 快捷键「快速翻译」：强制不语境、不思考
      state.enhanced = false;
      state.contextOn = false;
      state.thinking = 'off';
    } else if (options.mode === 'precise') {
      // 快捷键「精确翻译」：强制语境分析 + 思考模式
      state.enhanced = true;
      state.contextOn = true;
      state.thinking = 'on';
    } else {
      state.enhanced = matchEnhancedSite();
      state.contextOn = state.enhanced ? true : state.settings.contextEnabled !== false;
      state.thinking = state.enhanced ? 'on' : resolveThinkingMode();
    }
    applyDisplayClass();
    if (!state.settings.apiKey) {
      showHud('请先点击扩展图标 → 设置，填写 API Key', { error: true, autoHide: 8000 });
      return { ok: false, error: '未配置 API Key' };
    }

    if (options.force || hasLegacyTranslations()) removeTranslations();
    detachFollow();
    clearPending();

    const blocks = extractBlocks();
    if (!blocks.length) {
      showHud('没有找到可翻译的正文（或已经全部翻译）', { autoHide: 4000 });
      return { ok: false, error: '没有可翻译的文本' };
    }

    const viewportMode = state.settings.range !== 'page';

    state.blocks = blocks;
    state.pending = [];
    state.abort = false;
    state.context = null;
    state.total = 0;
    state.done = 0;
    state.failed = 0;
    state.running = true;
    if (state.enhanced) {
      showHud('增强模式：分析全文语境并开启思考…');
    } else if (state.contextOn) {
      showHud('正在分析全文语境…' + (state.thinking === 'on' ? '（思考模式）' : ''));
    } else {
      showHud('快速翻译中…');
    }

    try {
      if (state.contextOn) {
        try {
          state.context = await analyzeContext(blocks);
          if (state.context) {
            const bits = [state.context.style, state.context.topic].filter(Boolean);
            showHud('语境已建立：' + (bits.join(' · ') || '完成'));
          }
        } catch (err) {
          state.context = null;
          showHud('语境分析失败，改为直接翻译', { error: true });
          await sleep(900);
        }
      }
      if (state.abort) return { ok: false, error: '已取消' };

      // 语境分析要花一点时间，此时页面布局已稳定、用户也可能滚动过，重新取当前可视区
      let selected = viewportMode ? blocks.filter((b) => visibleBlock(b.el, 250)) : blocks;
      // 论文标题通常在最上面：即使当前没滚到顶部，也把正文第一个 H1 一起翻掉
      if (viewportMode) {
        const titleBlock = blocks.find((b) => b.el.tagName === 'H1' && !selected.includes(b));
        if (titleBlock) selected = selected.concat([titleBlock]);
      }
      if (!selected.length) {
        showHud('当前可视区没有可翻译的正文，往下滚动一点再试', { autoHide: 4000 });
        return { ok: false, error: '可视区没有可翻译内容' };
      }
      state.pending = blocks.filter((b) => !selected.includes(b));

      await translateBlocks(selected);
    } finally {
      state.running = false;
    }

    if (state.abort) {
      detachFollow();
      showHud('已停止翻译', { autoHide: 2500 });
      return { ok: true, done: state.done, failed: state.failed, aborted: true };
    }

    if (viewportMode && state.settings.follow && state.pending.length) {
      attachFollow();
      // 首轮翻译期间用户可能已经滚动过：立刻补翻当前可见的待翻段落，
      // 否则这些段落要等下一次滚动才会被翻，中间会留下大段未翻译正文。
      await followTick();
      if (state.following) {
        showHud(
          `已翻译 ${state.done} 段${state.failed ? `，失败 ${state.failed} 段` : ''} · 滚动继续翻译`,
          state.failed ? { error: true, autoHide: 6000 } : { autoHide: 2500 }
        );
      }
    } else if (state.failed > 0) {
      detachFollow();
      showHud(`完成 ${state.done} 段，失败 ${state.failed} 段`, { error: true, autoHide: 7000 });
    } else {
      detachFollow();
      showHud(`翻译完成：${state.done} 段`, { autoHide: 2500 });
    }

    return { ok: true, done: state.done, failed: state.failed, total: state.total, pending: state.pending.length };
  }

  async function toggleTranslate() {
    if (state.running) return { ok: false, error: '正在翻译中' };
    const hasTranslation = document.querySelectorAll('.ctx-trans').length > 0;
    if (!hasTranslation) return startTranslate({});
    const hidden = document.documentElement.classList.toggle('ctx-trans-hidden');
    applyDisplayClass();
    if (hidden && state.following) {
      detachFollow();
      showHud('译文已隐藏，已停止自动翻译', { autoHide: 2500 });
    } else if (
      !hidden &&
      !state.following &&
      state.pending.length &&
      state.settings.follow &&
      state.settings.range !== 'page'
    ) {
      attachFollow();
      showHud(`已显示译文 · 滚动继续翻译（剩余 ${state.pending.length} 段）`, { autoHide: 2500 });
    }
    return { ok: true, hidden };
  }

  function stopTranslate() {
    state.abort = true;
    state.following = false;
    state.explainGen += 1;
    state.explainQueue = [];
    detachFollow();
    clearPending();
    showHud('已停止翻译', { autoHide: 2500 });
    return { ok: true };
  }

  function getStatus() {
    return {
      ok: true,
      running: state.running,
      following: state.following,
      total: state.total,
      done: state.done,
      failed: state.failed,
      translated: document.querySelectorAll('.ctx-trans').length,
      explained: document.querySelectorAll('.ctx-explain-badge').length,
      hidden: document.documentElement.classList.contains('ctx-trans-hidden'),
      pending: state.pending.length,
      enhanced: state.enhanced,
      contextOn: state.contextOn,
      thinking: state.thinking,
      mode: state.enhanced ? 'enhanced' : state.contextOn ? 'context' : 'fast'
    };
  }

  /* ---------------- 划词翻译 ---------------- */
  let selBtn = null;
  let selCard = null;
  let selText = '';
  let selReqId = 0;

  function removeSelectionUI() {
    if (selBtn) {
      selBtn.remove();
      selBtn = null;
    }
    if (selCard) {
      selCard.remove();
      selCard = null;
    }
  }

  function clearSelectionUI() {
    selReqId += 1;
    removeSelectionUI();
  }

  function selectionAllowed() {
    return state.settings.selectionTranslate !== false;
  }

  function getSelectionText() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
    return String(sel.toString() || '').replace(/\s+/g, ' ').trim();
  }

  function getSelectionRect() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects();
    return rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
  }

  function insideSelectionUI(target) {
    return !!(target && target.closest && target.closest('.ctx-sel-card, .ctx-sel-btn'));
  }

  function positionCard(card, rect) {
    const margin = 10;
    const width = Math.min(340, window.innerWidth - margin * 2);
    card.style.width = width + 'px';
    const left = Math.min(Math.max(rect.left, margin), Math.max(margin, window.innerWidth - width - margin));
    let top = rect.bottom + 8;
    card.style.left = left + 'px';
    card.style.top = top + 'px';
    const height = card.offsetHeight;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - height - 8);
      card.style.top = top + 'px';
    }
  }

  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
        return;
      }
    } catch (e) {
      /* 回退到 execCommand */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) {
      /* 忽略 */
    }
  }

  function showSelectionButton(text) {
    clearSelectionUI();
    if (!selectionAllowed()) return;
    const rect = getSelectionRect();
    if (!rect) return;
    selText = text;
    const btn = document.createElement('div');
    btn.className = 'ctx-ui ctx-sel-btn';
    btn.textContent = '译';
    btn.title = '划词翻译';
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void translateSelection(text, rect);
    });
    (document.body || document.documentElement).appendChild(btn);
    selBtn = btn;
    const left = Math.min(Math.max(rect.right + 4, 8), window.innerWidth - 38);
    const top = Math.min(Math.max(rect.bottom + 6, 8), window.innerHeight - 38);
    btn.style.left = left + 'px';
    btn.style.top = top + 'px';
  }

  function createSelectionCard(rect) {
    clearSelectionUI();
    const card = document.createElement('div');
    card.className = 'ctx-ui ctx-sel-card';
    card.innerHTML =
      '<div class="ctx-sel-head"><span class="ctx-sel-title">划词翻译</span>' +
      '<button class="ctx-sel-close" type="button" aria-label="关闭">×</button></div>' +
      '<div class="ctx-sel-src"></div>' +
      '<div class="ctx-sel-trans loading">翻译中…</div>' +
      '<div class="ctx-sel-foot"><button class="ctx-sel-copy" type="button">复制译文</button></div>';
    card.querySelector('.ctx-sel-src').textContent =
      selText.length > 180 ? selText.slice(0, 180) + '…' : selText;
    card.addEventListener('mousedown', (e) => e.stopPropagation());
    card.querySelector('.ctx-sel-close').addEventListener('click', () => clearSelectionUI());
    card.querySelector('.ctx-sel-copy').addEventListener('click', () => {
      const trans = card.querySelector('.ctx-sel-trans');
      copyText(trans.textContent || '');
      const btn = card.querySelector('.ctx-sel-copy');
      btn.textContent = '已复制';
      setTimeout(() => {
        btn.textContent = '复制译文';
      }, 1200);
    });
    (document.body || document.documentElement).appendChild(card);
    positionCard(card, rect);
    selCard = card;
    return card;
  }

  async function translateSelection(text, rect) {
    const card = createSelectionCard(rect);
    const transEl = card.querySelector('.ctx-sel-trans');
    const reqId = ++selReqId;
    try {
      await readSettings();
      if (!state.settings.apiKey) throw new Error('未配置 API Key，请到扩展设置里填写');
      const enhanced = matchEnhancedSite();
      const thinking = enhanced ? 'on' : resolveThinkingMode();
      const lang = state.settings.targetLang || '中文（简体）';
      const title = (document.title || '').trim();
      let sys =
        `你是专业翻译引擎。把用户给出的文本翻译成${lang}，只输出译文，不要解释、不要加引号。` +
        '保留公式、代码、URL 和专有名词。';
      if (title) sys += `\n文章标题（仅用于把握语气）：${title}`;
      const content = await sendChat(
        [
          { role: 'system', content: sys },
          { role: 'user', content: text }
        ],
        { temperature: 0.2, maxTokens: thinking === 'on' ? 3000 : 1500, jsonMode: false, thinking }
      );
      if (reqId !== selReqId) return;
      transEl.classList.remove('loading');
      transEl.textContent = String(content || '').trim() || '（空译文）';
      positionCard(card, rect);
    } catch (err) {
      if (reqId !== selReqId) return;
      transEl.classList.remove('loading');
      transEl.classList.add('ctx-sel-error');
      transEl.textContent = '翻译失败：' + (err && err.message ? err.message : String(err));
      positionCard(card, rect);
    }
  }

  document.addEventListener(
    'mouseup',
    (e) => {
      if (!selectionAllowed()) return;
      if (insideSelectionUI(e.target)) return;
      setTimeout(() => {
        const text = getSelectionText();
        if (!text || text.length < 2 || text.length > 3000) {
          if (!text) clearSelectionUI();
          return;
        }
        showSelectionButton(text);
      }, 10);
    },
    true
  );

  document.addEventListener(
    'mousedown',
    (e) => {
      if (!selCard && !selBtn) return;
      if (insideSelectionUI(e.target)) return;
      clearSelectionUI();
    },
    true
  );

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && (selCard || selBtn)) {
        e.stopPropagation();
        clearSelectionUI();
      }
    },
    true
  );

  window.addEventListener(
    'scroll',
    () => {
      if (selCard || selBtn) clearSelectionUI();
    },
    { passive: true }
  );

  /* ---------------- 消息与调试 ---------------- */
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      const type = msg && msg.type;
      if (type === 'translate') {
        startTranslate({}).then(sendResponse);
        return true;
      }
      if (type === 'retranslate') {
        startTranslate({ force: true }).then(sendResponse);
        return true;
      }
      if (type === 'translateFast') {
        startTranslate({ mode: 'fast', force: true }).then(sendResponse);
        return true;
      }
      if (type === 'translatePrecise') {
        startTranslate({ mode: 'precise', force: true }).then(sendResponse);
        return true;
      }
      if (type === 'translateStart') {
        startTranslate({}).then(sendResponse);
        return true;
      }
      if (type === 'toggle') {
        toggleTranslate().then(sendResponse);
        return true;
      }
      if (type === 'stop') {
        sendResponse(stopTranslate());
        return false;
      }
      if (type === 'explain') {
        sendResponse(explainTranslated());
        return false;
      }
      if (type === 'clearExplain') {
        clearExplain();
        sendResponse({ ok: true });
        return false;
      }
      if (type === 'getStatus') {
        sendResponse(getStatus());
        return false;
      }
      return false;
    });
  }

  // 设置变化时立即切换显示方式（覆盖原文 / 双语对照），不需要重新翻译
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area && area !== 'local') return;
      if (changes.display) {
        state.settings.display = changes.display.newValue === 'bilingual' ? 'bilingual' : 'replace';
        applyDisplayClass();
      }
      if (changes.headingDisplay) {
        const v = changes.headingDisplay.newValue;
        state.settings.headingDisplay = ['follow', 'replace', 'bilingual'].includes(v) ? v : 'follow';
        applyDisplayClass();
      }
      if (changes.translateToc) {
        state.settings.translateToc = changes.translateToc.newValue !== false;
      }
      if (changes.enhancedSites) {
        state.settings.enhancedSites = Array.isArray(changes.enhancedSites.newValue) ? changes.enhancedSites.newValue : [];
      }
      if (changes.contextEnabled) {
        state.settings.contextEnabled = changes.contextEnabled.newValue === true;
      }
      if (changes.thinkingMode) {
        state.settings.thinkingMode = changes.thinkingMode.newValue;
      }
      if (changes.selectionTranslate) {
        state.settings.selectionTranslate = changes.selectionTranslate.newValue !== false;
      }
      if (changes.explainEnabled) {
        state.settings.explainEnabled = changes.explainEnabled.newValue !== false;
        if (state.settings.explainEnabled) {
          explainTranslated();
        } else {
          clearExplain();
        }
      }
    });
  }

  window.__ctxTranslate = {
    startTranslate,
    toggleTranslate,
    stopTranslate,
    getStatus,
    extractBlocks,
    removeTranslations,
    explainTranslated,
    clearExplain,
    // 供测试/调试使用
    parseJSON,
    makeBatches,
    meaningful,
    buildBlock,
    debugBlock: (el) => ({
      tag: el.tagName,
      skip: shouldSkip(el),
      toc: isToc(el),
      layout: hasLayout(el),
      hasBlockChild: !!el.querySelector(BLOCK_SELECTOR),
      text: buildBlock(el).text,
      rect: (() => {
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) };
      })()
    }),
    getContext: () => state.context
  };

  // 页面加载后先读取一次设置，划词翻译等功能需要它
  readSettings().catch(() => {});

  // 供自动化测试使用：设置 window.__CTX_TEST__ = true 后，等页面布局稳定再自动翻译
  if (window.__CTX_TEST__) {
    let started = false;
    const begin = () => {
      if (started) return;
      started = true;
      setTimeout(() => {
        startTranslate({}).catch(() => {});
      }, 120);
    };
    if (document.readyState === 'complete') {
      begin();
    } else {
      window.addEventListener('load', begin, { once: true });
      // 兜底：外部资源加载慢时也不让测试一直等
      setTimeout(begin, 1500);
    }
  }
})();

