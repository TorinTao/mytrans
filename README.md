# 语境翻译 · Context Translate

<p align="center"><img src="docs/screenshots/logo.png" width="340" alt="logo" /></p>

<p align="center">
  <img alt="Chromium Manifest V3" src="https://img.shields.io/badge/Chromium-MV3-4285f4">
  <img alt="Chrome 116+" src="https://img.shields.io/badge/Chrome-116%2B-4285f4">
  <img alt="Edge 116+" src="https://img.shields.io/badge/Edge-116%2B-0078d4">
</p>

自带 API Key 的 Chrome / Edge 双语翻译扩展。网页、论文、PDF 都能翻；看不懂的术语，可以点开看一版写给外行的「中译中」讲解。

## 主要功能

- **快速 / 增强两种模式**：普通网页默认快速翻译，成本低、速度快；论文站点或你加入的增强站点自动启用「语境分析 + 思考模式」，术语和语气更统一。
- **概念解释（中译中）**：翻译后找出可能看不懂的术语、缩写和学术黑话，在段落末尾显示 `💡`。点开按「一句话 → 打个比方 → 在这篇论文里 → 拆开说 → 容易误会 → 一个例子」讲明白，还能点「再简单点」换一种说法。
- **PDF 连续阅读**：左侧原始 PDF，右侧译文逐页追加；原文 / 本地、译文 / 笔记使用可拖拽页签，打开论文后自动隐藏顶栏。
- **公式与图表保护**：行内公式保留原始 MathML，整块公式、图表和表格默认跳过。
- **PDF 笔记与本地资料**：双击页面空白处加彩色光点笔记，支持实时预览编辑；可把原文、译文、笔记和阅读进度保存到本地目录，下次继续读。
- **划词翻译**：选中文字，点旁边的「译」气泡。
- **论文站点自动开始**：arXiv、DOI、PubMed、IEEE、ACM、Springer、Nature、ScienceDirect、OpenReview 等域名，打开弹窗即开始翻译。

## 预览

![翻译效果](docs/screenshots/translation.png)

![概念解释：按外行顺序读懂术语](docs/screenshots/explain.png)

![PDF 双栏阅读](docs/screenshots/pdf-reader.png)

更多界面：[弹窗](docs/screenshots/popup-fast.png)、[设置页](docs/screenshots/options.png)、[PDF 笔记](docs/screenshots/pdf-notes.png)、[本地资料库](docs/screenshots/pdf-library.png)。

## 安装

1. 从 [Releases](https://github.com/TorinTao/mytrans/releases) 下载安装包，或直接使用本仓库源码。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启右上角的 **开发者模式**。
3. 点 **加载已解压的扩展程序**，选择包含 `manifest.json` 的文件夹。
4. 首次安装会自动打开设置页；之后修改代码，在扩展页点刷新 ↻ 即可。

> 这是浏览器商店之外的加载方式，不能双击安装。使用安装包时请先解压。
>
> Chrome 和 Edge 各自维护独立的扩展数据：在其中一个浏览器里配置的 API Key、设置和笔记，不会自动同步到另一个。

## 浏览器兼容性

| 浏览器 | 状态 |
|---|---|
| Google Chrome 116+ | 支持，已在 Chrome 158 实测 |
| Microsoft Edge 116+ | 支持，已在 Edge 156 实测（加载方式同 Chrome） |
| 其他 Chromium 内核浏览器（如 Ego） | 兼容；已在 Ego lite 0.6.4.23 做过冒烟验证（加载、四个快捷键、content script 通信） |
| Firefox / Safari | 不支持；本项目依赖 `chrome.*` Manifest V3 API |

Edge 的扩展快捷键页是 `edge://extensions/shortcuts`，Chrome 是 `chrome://extensions/shortcuts`；两边都可以重新绑定。

## 配置 API Key

1. 到 <https://platform.deepseek.com/api_keys> 创建 Key（`sk-...`），充值少量金额即可用很久。
2. 打开扩展设置页，填入 Key，点 **保存设置**，再点 **测试连接**。

也支持任意 OpenAI 兼容接口：把「API 接口地址」改成对应的 base URL，并填写相应模型名。

## 使用

### 网页翻译

打开扩展弹窗，点 **翻译本页**。默认只翻当前可视区，向下滚动会自动继续；也可以在设置里改为整页翻译。

快速模式默认隐藏原文，只显示译文；增强模式默认双语对照。正文和标题的显示方式可以分别设置。

### 论文与 PDF

- 在 arXiv / DOI 等论文页或增强站点，点扩展图标就会自动开始翻译。
- 点弹窗里的 **PDF 翻译** 打开双栏阅读器：左侧保留 PDF 原始排版，右侧按页追加译文。可打开本地 PDF、粘贴论文链接，或从本地资料库恢复。
- PDF 顶栏默认隐藏；左侧可在 **原文 / 本地** 间切换。双击页面空白处可以加笔记，笔记会自动保存。
- 在 **本地** 里选择资料目录后，可以把当前论文的原文、译文、笔记和阅读位置保存到磁盘，下次直接恢复。

### 概念解释

翻译后，如果模型判断某段里有普通读者可能卡住的词，会在段落末尾出现 `💡 N`：

1. **一句话**：先给一个不用行话的直觉。
2. **打个比方**：用生活场景建立画面。
3. **在这篇论文里**：作者为什么需要它。
4. **拆开说**：按「解决什么问题 → 怎么运作 → 和相近概念的区别」展开。
5. **容易误会**：它不是什么、最常见的误解。
6. **一个例子**：具体、能验证的场景。

缩写和英文术语会补全称，例如 `latent variable（潜在变量）`。每个概念底部有 **「还是不懂？再简单点」**，会带着原段落再请求一版更通俗的讲解，换一个类比，追加在原卡片里。

默认每轮最多解释 20 段，使用快速模型，会额外消耗少量 token；点一次「再简单点」会再调用一次接口。解释由 AI 生成，只作阅读辅助，关键结论仍建议回看原文或 PDF。

## 设置

| 设置 | 说明 |
|---|---|
| API 接口地址 / Key / 模型 | 接口配置，Key 只保存在本机 |
| 增强站点 | 每行一个域名，支持子域名；命中后强制语境 + 思考 |
| 翻译范围 | 当前可视区（默认）/ 整页 |
| 正文、标题显示方式 | 覆盖原文 / 双语对照 |
| 概念解释 | 默认开启；关闭后不再请求，已有浮标会移除 |
| 划词翻译 | 默认开启 |
| 论文站点自动翻译 | 默认开启 |
| 高级参数 | 每批段落数、并发、单页上限、JSON 模式 |

快捷键可在 `chrome://extensions/shortcuts`（Edge 为 `edge://extensions/shortcuts`）修改：

| 快捷键 | 功能 |
|---|---|
| `Alt+Shift+3` | 按当前站点模式启动翻译 |
| `Alt+Shift+F` | 快速翻译 |
| `Alt+Shift+2` | 精确翻译（语境 + 思考） |
| `Alt+Shift+1` | 显示 / 隐藏译文 |

> 旧默认键 `Alt+Shift+T/P/R` 在 Chrome / Edge 中都无法注册（被浏览器或系统占用）；改用数字组合后已在两者实测可用。已经安装旧版、快捷键一栏为空的话，更新不会自动补上，请到快捷键页点「恢复默认」或手动绑定 `Alt+Shift+1/2/3`。如果你之前自定义过快捷键，会保留你的设置。

## 隐私与安全

- API Key 只保存在 `chrome.storage.local`，不会同步，也不会提交到仓库。
- 页面文本会发送给你配置的接口服务商；扩展没有自己的服务器，无统计、无广告、不收集浏览记录。
- 仓库不含真实 Key；测试用的 `.test-key.txt` 已被 `.gitignore` 排除。

## 开发与测试

依赖 Node.js 18+、Chromium 内核浏览器（Chrome 或 Edge）；生成图标需要 Python 3 + Pillow。

```powershell
node test/test-background.js    # 后台单元测试
node test/pdf-layout-test.mjs   # PDF 版面与公式保护
node test/enhanced-test.js      # 增强站点 vs 快速模式
node test/selection-test.js     # 划词翻译
node test/explain-test.js       # 概念解释：浮标、卡片、再简单点
node test/explain-preview.js    # 生成概念卡片截图
```

更多真实 Chromium 测试：

```powershell
node test/pdf-test.js --extension          # 加载扩展，验证 PDF 阅读器
node test/pdf-test.js --extension --auto   # 自动翻译
node test/pdf-test.js --extension --tree   # 本地资料目录
node test/options-browser-check.js         # 操作设置页
node test/browser-compat-check.js          # 端到端：快捷键、注入、消息、翻译
```

真实接口测试会消耗少量 API 费用。先在项目根目录创建 `.test-key.txt` 写入 `sk-...`，再运行：

```powershell
node test/real-api-test.js
```

如果浏览器不在默认路径，扩展加载类测试（`options-browser-check`、`pdf-test`、`browser-compat-check`）读取 `BROWSER_PATH`；旧截图脚本仍用 `CHROME_PATH`。例如用 Edge 跑扩展加载测试：

```powershell
$env:BROWSER_PATH = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node test/options-browser-check.js
node test/pdf-test.js --extension
```

完整测试脚本见 `test/`。

## 常见问题

| 现象 | 处理 |
|---|---|
| 提示未配置 Key / `401` / `402` | 检查设置页 Key；`401` 多为 Key 错误，`402` 为余额不足 |
| 点了没反应 | `chrome://`、`edge://`、扩展商店等页面不支持注入；PDF 请走弹窗里的「PDF 翻译」 |
| 更新后样式混排 | 刷新页面，或点弹窗里的「重新翻译」 |
| 快捷键无效 | 到 `chrome://extensions/shortcuts`（Edge 为 `edge://extensions/shortcuts`）检查冲突；浏览器保留键不能绑定 |
| 没有 💡 浮标 | 确认概念解释已开启；该段可能没有被模型判定为需要解释 |
| 论文里的图错位 | 图由原网站用 SVG 渲染，扩展只翻译图注、不改图形；可用无扩展窗口对照 |

## 已知限制

- 不翻译 iframe、视频字幕和图片文字；PDF 使用独立阅读器。
- 整块公式、图表和表格默认跳过；行内公式保留原始 MathML。
- 增强模式更慢、更贵；概念解释也会额外调用接口。
- 概念解释是 AI 生成的辅助理解，不保证学术准确性。
- PDF 导出的译文版是图像页；需要复制文字时请用同时保存的 HTML / Markdown。

## 仓库说明

- 版本历史和安装包见 [Releases](https://github.com/TorinTao/mytrans/releases)。
- 截图在 `docs/screenshots/`；图标由 `tools/gen_icons.py` 生成。
- 本仓库不包含任何真实 API Key、Cookie 或个人信息。
