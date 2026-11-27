/* 语境翻译 — 共享默认配置（background / options 使用） */
globalThis.CTX_DEFAULTS = {
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  targetLang: '中文（简体）',

  // 默认快速翻译：不做语境分析、不开启思考
  contextEnabled: false,
  thinkingMode: 'off', // auto: 学术/公式页面开启 | on: 始终开启 | off: 始终关闭
  // 增强站点：命中的页面强制「语境分析 + 思考模式」
  enhancedSites: [],
  settingsVersion: 2,

  batchSize: 12,
  concurrency: 2,
  maxBlocks: 300,
  maxCharsPerBatch: 3500,
  jsonMode: true,
  range: 'viewport',
  follow: true,
  translateTables: false,
  translateToc: true,
  display: 'replace', // 正文：replace 覆盖原文（默认） | bilingual 双语对照
  headingDisplay: 'follow', // 标题：follow 同正文 | replace 覆盖原文 | bilingual 双语对照
  animation: true, // 翻译中的段落高亮动画
  selectionTranslate: true, // 划词翻译
  explainEnabled: true, // 概念解释（中译中）：自动标出难懂术语，点 💡 看外行版详解，可再点“再简单点”
  autoTranslateOnOpen: true, // 论文站点点击图标或打开 PDF 时自动翻译
  displayManual: false // 用户是否手动指定过显示方式
};
