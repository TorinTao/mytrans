# 语境翻译 · Context Translate

<p align="center"><img src="docs/screenshots/logo.png" width="340" alt="logo" /></p>

<p align="center">
  <a href="https://github.com/TorinTao/mytrans/releases/latest"><img alt="Release v1.12.1" src="https://img.shields.io/badge/release-v1.12.1-e879a4"></a>
  <img alt="Chrome Manifest V3" src="https://img.shields.io/badge/Chrome-MV3-4285f4">
  <img alt="Chrome 116+" src="https://img.shields.io/badge/Chrome-116%2B-4285f4">
</p>

一个**自带 API Key** 的 Chrome 双语翻译扩展，浅色白粉界面。

- **默认快速翻译**：不分析语境、不开启思考，只看当前可视区，速度快、费用低
- **增强站点**：把你常看的论文/专业站点加入列表，自动启用「语境分析 + 思考模式」，译文更准
- **划词翻译**：选中任意文字，点旁边的「译」气泡即可翻译并复制
- **概念解释（中译中）**：翻译后自动找出难懂的概念和术语，段落末尾出现 💡 浮标，点开就是通俗解释小卡片
- **论文站点点击即翻译**：在 arXiv / DOI 等论文页或增强站点，点扩展图标就自动开始
- **PDF 连续译文**：左侧原文按页滚动，右侧译文逐页追加，读完整篇不丢上下文；打开论文后隐藏顶栏，原文与本地资料在同一栏切换
- **浏览器式页签**：原文 / 本地、译文 / 全文小结 / 笔记都做成可拖拽的标签栏，左右拖动（或 Alt+←/→）交换顺序，下次打开保持布局
- **PDF 笔记**：双击页面空白处即可添加，红、黄、绿光点标记，悬停查看；单栏实时预览编辑，输入即渲染，也可切换 Markdown 源码，本机自动保存；空白卡片关闭时自动删除
- **本地资料库**：自选保存目录，导出 PDF / HTML / Markdown 译文和笔记，离线恢复阅读进度与译文

> 翻译能力走你自己的 DeepSeek（或任意 OpenAI 兼容）账号，Key 只保存在本机浏览器，不会上传到任何第三方仓库或服务。

## 最近更新

### v1.12.1（2026-11-26）

- 修复本地资料库无法新建文件夹的问题：选择根目录和重新连接目录时都会申请读写权限
- 新建、重命名输入框增加 `✓` / `×` 按钮，不再只能靠 `Enter` 确认
- 重名、权限不足等失败原因直接显示在输入框下方，并保留输入内容方便修改
- 中文输入法选词时按 `Enter` 不会误提交

### v1.12.0

- PDF 阅读器的原文 / 本地、译文 / 全文小结 / 笔记改为浏览器式页签
- 页签可拖动换位，也可用 `Alt+←/→` 移动，刷新或重新打开后保持顺序

## 预览

| 弹窗（快速模式） | 弹窗（增强站点） |
|---|---|
| ![popup fast](docs/screenshots/popup-fast.png) | ![popup paper](docs/screenshots/popup-paper.png) |

| 设置页 | 划词翻译 |
|---|---|
| ![options](docs/screenshots/options.png) | ![selection](docs/screenshots/selection.png) |

![概念解释（中译中）：点段落末尾的 💡 查看通俗解释](docs/screenshots/explain.png)

![翻译效果](docs/screenshots/translation.png)

## 功能特性

- **两种翻译模式**
  - 快速：不语境、不思考，成本最低
  - 增强站点：自动「语境分析 + 思考模式」，术语和语气更统一
- **可视区优先**：只翻当前屏幕，滚动自动继续；也可改为整页
- **显示方式可拆**：正文 / 标题分别设置「覆盖原文」或「双语对照」，切换立即生效
- **隐藏原文开关**：快速模式默认隐藏原文，语境/增强模式默认双语对照
- **划词翻译**：选中文字 → 粉色「译」气泡 → 译文卡片（含原文、复制、Esc 关闭）
- **概念解释（中译中）**：翻译完成后自动判断哪些概念/术语普通读者可能看不懂，在段落末尾生成 💡 浮标；点浮标展开小卡片，包含术语、一句话直觉、60~180 字通俗解释和可选例子；点空白或 Esc 关闭
- **论文站点点击图标即翻译**：arXiv / DOI 等域名或增强站点，打开弹窗即自动开始
- **目录翻译**：论文侧边目录、页内锚点导航；覆盖模式直接替换链接文字，链接仍可点
- **公式友好**：行内 MathML 用占位符保护并还原，整块公式、图表和表格默认跳过
- **翻译动画**：翻译中的段落有粉色脉冲高亮，完成淡入
- **快捷键**：启动 / 快速 / 精确 / 开关译文，均可在 Chrome 快捷键页修改

## 翻译模式

| 模式 | 触发方式 | 行为 | 费用/速度 |
|---|---|---|---|
| 快速（默认） | 普通网页 | 直接逐段翻译 | 最低 / 最快 |
| 语境 | 设置里开启「启用 AI 智能上下文」 | 先分析全文语境再翻译 | 略高 |
| 增强站点 | 域名加入增强列表，或命中论文域名 | 语境分析 + 思考模式 | 明显更高 / 更慢 |

## 安装

> 当前版本 **v1.12.1**。可以直接从 [Releases](https://github.com/TorinTao/mytrans/releases/latest) 下载 zip，解压后加载；也可以从源码加载。

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）
2. 右上角开启 **开发者模式**
3. 点 **加载已解压的扩展程序**，选择包含 `manifest.json` 的目录；如果下载的是 Release 压缩包，先解压再选择解压后的文件夹
4. 首次安装会自动打开设置页；没有的话点扩展图标 → 设置

> 从源码加载，Chrome 商店之外无法一键安装；后续更新代码后在扩展页点刷新 ↻ 即可。

## 配置 API Key

1. 打开 <https://platform.deepseek.com/api_keys> 注册并创建 Key（`sk-...`）
2. 充值少量金额（几元即可用很久）
3. 扩展设置页填入 Key → 保存 → 点「测试连接」

支持任意 OpenAI 兼容接口：把「API 接口地址」改成对应 base URL（如 `https://api.openai.com/v1`），模型名相应修改即可。

## 使用

### PDF 论文阅读

点击弹窗里的 **PDF 翻译** 打开双栏阅读器。在 PDF / arXiv 标签页中，入口会带入当前论文链接；也可以打开本地 PDF，或粘贴 arXiv 摘要页、HTML 页、PDF 链接。

PDF 加载后默认自动连续翻译，先处理当前阅读页，再依次处理其余页面。从本地资料恢复时复用已有译文、语境与术语表，仅补译缺失段落；全部已译时无需 Key 或接口请求。阅读时顶栏隐藏，左侧栏通过 **原文 / 本地** 两个按钮切换；关闭自动翻译后，右侧会出现 **开始翻译全文** 入口。未配置 Key 时仍可阅读原文和编辑笔记，填写 Key 后再开始翻译。设置中的 **论文站点点击图标或打开 PDF 时自动翻译** 可关闭自动行为。

- 左侧保留 PDF 原始排版与可选择的文字；选中文字后松开鼠标即可结合当前页语境翻译。
- 原文按页上下连续排列，使用滚轮或触控板即可阅读。右侧译文按页向下追加，翻到第 2 页、第 3 页时前面的译文仍保留在同一张阅读纸里，不会随当前页切换被替换。仅渲染可见页及附近页面，滚回已翻译页面不会重复调用接口。调整窗口大小时保留页内阅读位置。
- 未翻译时右侧只显示开始入口；翻译后按标题、摘要与正文排版。首页作者信息、邮箱、脚注与页脚默认折叠。在 PDF 原文中划选文字，松开鼠标即自动翻译，无需点击按钮。卡片就近显示在选区下方或上方，自动避让窗口边缘，长译文在卡片内滚动并可复制；原文滚动、翻页或调整窗口大小时关闭。
- 右侧提供 **译文 / 全文小结 / 笔记**。**全文小结** 在点击标签时读取整篇正文（停在参考文献前），覆盖研究问题、方法与创新、实验与主要结果、结论与意义；不是逐页摘要，翻页不会重新生成。保存到本地资料后会随论文恢复。使用已有 API 配置与目标语言；翻译时先从论文开头建立主题和术语表，再结合相邻页翻译。
- 右侧页签栏的 **保存文件** 可直接保存到当前本地目录；尚未连接目录时会打开本地资料选择目录。保存与恢复的完整内容见下方 [本地保存与再次阅读](#本地保存与再次阅读)。
- 图表、独立公式和无法可靠识别的区域以原文截图保留；点击图表可放大查看，按 Esc 或再次点击关闭；行内公式使用原图占位符，接口遗漏或改变占位符时会重试，不会直接显示错误公式。
- 翻译过程中关闭或刷新页面会中止后续请求，已完成的译文保留；已发出的接口请求可能仍产生费用。需要下次继续阅读时，点击右侧 **保存文件**（或左侧 **本地 → 保存当前论文**）；从资料库重新打开即可恢复已保存的译文，无需再次调用翻译接口。未保存到目录的译文仍只保留在阅读页内存中。

PDF 版面分析采用保守规则，不是完整 OCR。复杂布局可能有额外正文被原样保留；扫描页、旋转页保留原图，不自动 OCR；暂不支持加密 PDF，文件上限 60 MB / 500 页。切回 **原文** 始终可以核对原始页面。

![PDF 双栏阅读与翻译](docs/screenshots/pdf-reader.png)

![PDF 上下连续阅读（模拟接口界面演示）](docs/screenshots/pdf-continuous-reading.png)

连续阅读回归覆盖真实滚轮跨页、译文逐页追加、已译页面缓存、远处页面释放画布、跨页添加笔记、缩放后的阅读位置保持，以及浏览器式页签的拖动换位和顺序持久化。

验证样本：arXiv [Attention Is All You Need](https://arxiv.org/abs/1706.03762)（15 页）与 [BERT](https://arxiv.org/abs/1810.04805)（16 页）。已检查全部 31 页的图形排除；真实 DeepSeek 接口验证了两篇论文第 1、3 页的翻译与划词，另验证了 Attention 第 2 页引言的完整翻译。全文小结使用模拟接口验证了整篇读取、参考文献截断、翻页复用、本地保存与导出，未用真实 Key 复核摘要文字质量。16 项版面回归覆盖引用编号密集的句尾、作者-年份引用续行、跨行续句、自然段间距和图表/公式保护。全文翻译、停止后的迟到响应、重试、本地文件、无效文件和原图像素一致性使用模拟接口在真实 MV3 扩展中验证。接口实现依据 [DeepSeek 文档](https://api-docs.deepseek.com/zh-cn/) 与 [JSON Output 说明](https://api-docs.deepseek.com/zh-cn/guides/json_mode/)。

### PDF 笔记卡片

右侧 **译文 / 全文小结 / 笔记** 中的 **笔记** 用于记录整篇 PDF 的阅读笔记：单栏实时预览编辑，输入后立即得到接近 Obsidian 的渲染效果，自动保存到本机。顶栏可切换 Markdown 源码；翻页时内容保持不变，切换论文会显示对应论文的笔记，重新打开文件后恢复。全文笔记与下述光点笔记分别保存。

![PDF 全文笔记](docs/screenshots/pdf-document-notes.png)

1. 双击 PDF 页面空白处即可添加笔记；也可以点击 **在原文添加笔记**，选择红、黄、绿中的一种颜色，再点击需要标记的位置。
2. 卡片内是单栏实时预览编辑区：输入内容立即渲染，顶部工具栏支持粗体、斜体、标题、列表、引用和代码块。需要直接写 Markdown 时点 **Markdown** 切换源码，改完点 **预览** 返回；支持标题、强调、列表、待办、引用、表格、链接和代码块。内容自动保存，完成后点击 **完成** 或关闭卡片。关闭时没有任何内容的卡片会自动删除；有内容则保留。
3. 鼠标悬停光点即可查看笔记，移入卡片后仍保持展开。点击 **编辑** 可继续输入，也可切换颜色；删除后 10 秒内可撤销。

笔记按 PDF 文件内容和页码关联，调整窗口大小后光点位置保持不变。同一份文件通过链接或本地打开会恢复相同笔记。笔记自动保存在此浏览器的扩展 IndexedDB 中，不调用翻译接口、不写入原 PDF，也不跨设备同步；未导出的笔记会随卸载扩展或清除扩展数据而删除。保存到本地资料目录后，可以从目录恢复。Markdown 渲染依赖随扩展本地打包，渲染前会清理脚本与危险 HTML。

![PDF 笔记单栏实时编辑](docs/screenshots/pdf-notes.png)

笔记回归测试随 `node test/pdf-test.js --extension` 运行，覆盖双击空白添加、空白卡片自动删除、三色光点、悬停、单栏实时编辑、工具栏与 Markdown 源码切换、手机宽度适配、HTML 转 Markdown、保存与重新打开、跨文件隔离、页面与缩放定位、保存失败重试、危险 Markdown 过滤，以及删除撤销。该套件关闭自动翻译以独立验证手动操作；`node test/pdf-test.js --extension --auto` 验证默认自动翻译、停止与继续、切换文件时丢弃过期响应、缺少 Key、本地上传、存档补译与完整缓存复用。

### 本地保存与再次阅读

1. 点击左侧 **本地**，再点击 **选择根目录**，在系统目录选择器中指定本地资料的位置并允许读写。此目录在导航中显示为 `root`，之后会记住；若要整理文件夹或保存译文，需要写入权限。
2. 点击 **保存当前论文** 打开保存界面。不指定位置时保存到 `root/default`；点击 **选择文件夹** 可在树形界面选择任意层级，或在选中文件夹内 **新建文件夹**。点击 **使用此文件夹** 后，再点击 **保存当前论文**。`default` 在首次保存时创建。
3. **本地** 导航按真实目录层级显示论文；点击文件夹展开或收起，点击论文直接切回 **原文** 阅读。原始 PDF、已翻译内容、全文小结、全文笔记、光点笔记、上次页码、页内滚动位置和标签页会恢复。也可以换一台电脑，选择复制过去的整个资料目录。
4. 修改译文或笔记后，再次点击 **保存当前论文** 更新磁盘资料。目录不是实时同步；浏览器可能在重启后要求点击 **连接目录** 重新授权。

已打开的存档默认保存回原文件夹；新打开的 PDF 默认使用 `default`。更换保存文件夹会另存一份，原资料保留。每篇论文在导航中只有一个条目，内部原文、译文、笔记和保存版本不会重复展开；每次保存写入完整版本后才更新索引，旧版本会保留。

```text
root
├── default
│   └── 论文 A.pdf
└── folder1
    └── folder1.2
        └── 论文 B.pdf  （译文、全文小结、笔记）
```

导航支持搜索文件名或文件夹路径、刷新。它位于左侧 **本地** 页签，和 **原文** 并列，点击标签即可切换；打开论文后自动回到原文。

文件夹行悬停时显示 `+` 和 `⋯`：`+` 新建子文件夹，`⋯` 或右键打开操作菜单，可重命名、删除；也可以按 `F2` 重命名、`Delete` 删除。名称直接在树中编辑，`Enter` 或 `✓` 确认、`Esc` 或 `×` 取消；重名或权限不足时错误会显示在输入框下方。删除前会二次确认，并递归删除文件夹内的译文、笔记和原文件。

![论文树状导航](docs/screenshots/pdf-library-tree.png)

![文件夹操作菜单](docs/screenshots/pdf-library-folder-menu.png)

![可视化选择保存文件夹](docs/screenshots/pdf-folder-picker.png)

`node test/pdf-test.js --extension --tree` 使用真实 Chromium 文件读写验证默认保存、创建嵌套目录、取消选择、无效名称、指定位置另存、导航恢复、更新原目录、搜索、**原文 / 本地** 切换，文件夹的新建、行内重命名、`✓` 确认按钮、重名错误就地提示、递归删除和 `F2` / `Delete` 快捷键，以及页签栏 **保存文件** 按钮。

每个保存版本包含：

| 文件 | 用途 |
|---|---|
| `原文.pdf` | 原始 PDF 的完整副本 |
| `译文.pdf` | 排版后的译文，图表和公式保留原图；当前采用 150 dpi 图像页面，适合阅读、打印，不提供 PDF 文字选择 |
| `译文.html` / `译文.md` | 可复制文字的译文，含全文小结、页码及图表引用 |
| `笔记.md` | 全文笔记和按页整理的彩色光点笔记 |
| `阅读记录.json` | 阅读器恢复译文、位置和笔记所需的数据，不含接口 Key |
| `图像/` | HTML / Markdown 使用的原图、表格、公式图片 |

部分翻译也可保存：未完成页面或段落会明确保留原文。请保留论文目录中的 `资料索引.json`、当前版本的 `阅读记录.json` 和原 PDF，以便再次打开；HTML / Markdown 需要与 `图像/` 一起移动。资料库恢复会核对原 PDF 的 SHA-256，并优先保留浏览器中更新的笔记。

![本地资料](docs/screenshots/pdf-library.png)

本地资料测试使用真实 Chromium File System Access 读写（以测试目录替代系统目录选择器），覆盖导出 PDF 可读性、文件内容、保存中断、权限拒绝、记录校验，以及清空浏览器笔记并禁用网络后从目录恢复。整个过程不需要重新调用翻译 API。

**目录索引** 会列出所选目录及子目录中的普通 PDF 和已保存论文。点击文件名或 **打开** 即可阅读；已保存论文会恢复译文和笔记。可按文件名、相对路径搜索，按最近更新或名称排序；外部增删文件后点击 **刷新** 更新列表。保存版本内的原文、译文和历史版本不会重复出现在列表中，目录会在下次打开时记住。

索引只读取文件信息，打开时才加载 PDF 内容。大目录最多扫描 20,000 个条目、32 层子目录，达到上限或部分路径无法读取时会提示；可关闭弹窗取消扫描，或选择较小的子目录。

![本地 PDF 目录索引](docs/screenshots/pdf-directory-index.png)

### 弹窗

设置页按 **接口配置 / 增强站点 / 阅读与翻译 / 语境与思考** 分页显示。点击导航切换分类，未保存的输入会保留；底部 **保存设置** 会保存所有分类。刷新或前进、后退会恢复对应分类；无效输入会自动定位到所在分页。

- **翻译本页 / 停止 / 继续翻译**：按当前模式翻译可视区
- **隐藏译文**：切换译文显示；隐藏时恢复原文
- **重新翻译**：清空本页旧译文重新跑
- **本站 加入增强**：一键把当前域名加入增强站点
- **隐藏原文**：快速模式默认隐藏，其他模式默认双语对照；手动切换后记住选择
- **概念解释**：翻译后是否自动生成中译中解释浮标，默认开启；关闭后立即移除已有浮标

### 快捷键

| 快捷键 | 功能 |
|---|---|
| `Alt+Shift+R` | 启动翻译（按站点模式：增强站点走语境 + 思考，普通页面走快速） |
| `Alt+Shift+F` | 快速翻译当前可视区 |
| `Alt+Shift+P` | 精确翻译（强制语境分析 + 思考模式） |
| `Alt+Shift+T` | 开关译文显示 |

可在 `chrome://extensions/shortcuts` 修改。注意 Chrome 保留的快捷键（如 `Ctrl+R` 刷新、`Ctrl+T` 新标签页）无法绑定给扩展。

### 划词翻译

选中文字后点粉色「译」气泡；卡片会显示原文摘要和译文，支持「复制译文」，按 `Esc` 或点击空白处关闭。可在设置里关闭。

### 概念解释（中译中）

翻译完成后，扩展会把译文交给模型判断：哪些术语、缩写、特定表达是普通读者（有一般理工科背景、但不熟悉这个细分领域）可能看不懂的。识别到后，在对应段落译文末尾加一个 `💡 N` 浮标：

- 点浮标展开小卡片：术语、类型、一句话直觉、60~180 字通俗解释，以及可选的例子
- 点卡片外空白、按 `Esc` 或滚动页面都会关闭
- 标题、目录、公式和图表内容不会生成浮标
- 弹窗和设置页都能关闭「概念解释」；关闭后不再请求解释接口，已有浮标也会移除

默认每轮翻译最多解释 20 段，避免整页翻译时产生过多请求；解释使用快速模型（不思考），会额外消耗少量 token。解释由 AI 生成，只作阅读辅助，关键结论仍建议回看原文或 PDF。

### 论文站点点击即翻译

arXiv、DOI、PubMed、IEEE、ACM、Springer、Nature、ScienceDirect、Semantic Scholar、OpenReview、JMLR、NeurIPS、ACL Anthology 等域名，或你加入的增强站点：打开弹窗时若本页还没翻译，会自动开始。可在设置里关闭。

## 设置项

| 设置 | 说明 |
|---|---|
| API 接口地址 / API Key / 模型 | 接口配置；Key 仅存本机 |
| 增强站点 | 每行一个域名，支持子域名；命中后强制语境 + 思考 |
| 论文站点点击图标即翻译 | 默认开启 |
| 目标语言 | 默认中文（简体） |
| 翻译范围 | 当前可视区（默认）/ 整页 |
| 滚动时自动翻译新段落 | 默认开启 |
| 翻译表格单元格 | 默认关闭 |
| 正文显示方式 | 覆盖原文（默认）/ 双语对照 |
| 标题显示方式 | 同正文（默认）/ 覆盖 / 双语 |
| 翻译目录 / 文章内导航 | 默认开启 |
| 翻译中高亮动画 | 默认开启 |
| 启用划词翻译 | 默认开启 |
| 概念解释（中译中） | 默认开启；翻译后自动标出难懂术语，点 💡 查看通俗解释 |
| 普通页面：启用 AI 智能上下文 | 默认关闭（快速翻译） |
| 普通页面：思考模式 | 默认关闭；增强站点会强制开启 |
| 高级参数 | 每批段落数、并发、单页上限、JSON 模式 |

## 隐私与安全

- API Key 只保存在 `chrome.storage.local`，不会同步、不会提交到仓库
- 页面文本会发送给你配置的接口服务商（翻译必须），不经过其他服务器
- 无统计、无广告、不写 cookie、不收集浏览记录
- 仓库中不含任何真实 Key；测试用 Key 放在本地 `.test-key.txt`，已被 `.gitignore` 忽略

## 项目结构

```
context-translate/
├── README.md              # 项目说明
├── .gitignore             # 忽略 Key、测试产物等
├── manifest.json          # MV3 清单
├── background.js          # 后台：接口调用、JSON 降级、快捷键命令分发
├── content.js             # 正文抽取、语境分析、翻译渲染、划词翻译、概念解释
├── content.css            # 译文/覆盖/动画/划词/概念卡片样式
├── popup.html / popup.js  # 工具栏弹窗
├── options.html / options.js  # 设置页
├── shared.js              # 默认配置（background / options 共用）
├── ui.css                 # 弹窗与设置页共用的粉白界面样式
├── pdf.html / pdf.css / pdf-reader.mjs  # 双栏 PDF 阅读、语境翻译、全文小结、划词
├── pdf-scroll-view.mjs     # 连续滚动、按需渲染、当前页跟随与阅读位置恢复
├── pdf-layout.mjs / pdf-compat.js      # 保守版面分析、公式保护、浏览器兼容
├── pdf-notes.mjs / pdf-note-store.mjs  # 笔记光点、Markdown 卡片与 IndexedDB 保存
├── pdf-live-note.mjs  # 单栏实时预览编辑器、Markdown 源码切换与 HTML → Markdown
├── pdf-document-notes.mjs  # 右侧全文笔记、实时编辑与自动保存
├── pdf-library.mjs / pdf-archive-store.mjs / pdf-export.mjs  # 本地资料库、版本保存与译文导出
├── pdf-directory-index.mjs # 目录递归索引，读取 PDF 文件信息与保存记录
├── pdf-library-tree.mjs    # 文件夹树、可视化保存位置与目录名称校验
├── vendor/pdfjs/           # 内置 PDF.js 4.10.38 与 Apache-2.0 许可证
├── vendor/markdown/        # 内置 Marked、DOMPurify 与许可证
├── vendor/pdf-lib/         # 内置 PDF-LIB 1.17.1 与 MIT 许可证
├── icons/                 # 16 / 48 / 128 图标（tools/gen_icons.py 生成）
├── docs/screenshots/      # README 截图
├── tools/
│   └── gen_icons.py       # 图标生成脚本（Pillow）
└── test/                  # 页面级/端到端测试（生成物被 gitignore）
    ├── unit.html / harness.html / run-tests.ps1
    ├── test-background.js
    ├── enhanced.html / enhanced-test.js
    ├── selection.html / selection-test.js
    ├── explain.html / explain-test.js / explain-preview.js
    ├── title-offscreen-test.js
    ├── figure-safety.html / figure-safety-test.js
    ├── follow.html / follow-gap-test.js
    ├── real-api-test.js
    ├── make-paper-fixture.js / paper-test.js / paper-real-test.js
    ├── popup-preview.js / options-preview.js / pending-preview.js / screenshot.js
```

## 开发与测试

依赖：Node.js（18+）、Chrome、可选 Python 3 + Pillow（生成图标）。

```powershell
# 后台单元测试（无需 Chrome）
node test/test-background.js

# PDF 版面与公式保护测试
node test/pdf-layout-test.mjs

# 将两篇测试论文保存到 test/fixtures/（该目录已忽略）
# https://arxiv.org/pdf/1706.03762 -> attention.pdf
# https://arxiv.org/pdf/1810.04805 -> bert.pdf
node test/pdf-test.js
# 真实 DeepSeek 测试，读取 .test-key.txt 或 DEEPSEEK_API_KEY
node test/pdf-test.js --real
# 真正加载 MV3 扩展（通过 Chrome 的 Extensions.loadUnpacked 调试接口）
node test/pdf-test.js --extension
# 自动翻译与本地资料专项测试
node test/pdf-test.js --extension --auto
node test/pdf-test.js --extension --tree

# 独立 Chrome 配置中加载真实扩展，操作设置页并截图
node test/options-browser-check.js

# 页面级测试：无头 Chrome 加载 unit.html / harness.html
powershell -ExecutionPolicy Bypass -File test/run-tests.ps1

# 增强站点 vs 快速模式
node test/enhanced-test.js

# 划词翻译
node test/selection-test.js

# 屏幕外标题回归
node test/title-offscreen-test.js

# 滚动补翻 / 批次失败拆分重试
node test/follow-gap-test.js

# 图形保护：SVG / foreignObject 内的文字不能被翻译或改动
node test/figure-safety-test.js

# 概念解释（中译中）：浮标生成、卡片交互、关闭开关
node test/explain-test.js

# 生成弹窗/设置页/翻译中/概念解释截图（输出到 test/ 或 docs/）
node test/popup-preview.js
node test/options-preview.js
node test/pending-preview.js
node test/screenshot.js
node test/explain-preview.js
```

真实接口测试（会消耗少量 API 费用）：

```powershell
# 在项目根目录创建 .test-key.txt，写入 sk-...（该文件不会被提交）
node test/real-api-test.js
```

论文页测试需要本地保存的 arXiv HTML 页面：

```powershell
node test/make-paper-fixture.js "C:\path\to\saved-page.html"
node test/paper-test.js
```

如果 Chrome 不在默认安装路径，设置环境变量：

```powershell
$env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
```

已知通过情况：后台单元测试 26/26、页面测试 15/15、增强站点 12/12、划词 8/8、屏幕外标题 4/4、滚动补翻 6/6、图形保护 6/6、概念解释 13/13；manifest 用 Chrome 自带 `--pack-extension` 验证通过。

## 常见问题

| 现象 | 处理 |
|---|---|
| 点了没反应 / 提示未配置 Key | 设置页填写 Key，点「测试连接」 |
| `API 401` | Key 错误或已删除 |
| `API 402` / 余额不足 | 去平台充值 |
| `API 400 response_format` | 已自动降级；仍报错可关闭设置里的 JSON 模式 |
| 快捷键无效 | `chrome://extensions/shortcuts` 检查冲突或改键；Ctrl+R 等保留键不可绑定 |
| 更新后样式混排 | 点「重新翻译」或刷新页面，新版本会自动清理旧格式译文 |
| 页面提示无法注入 | `chrome://`、扩展商店等页面不支持；PDF 请使用弹窗中的“PDF 翻译”入口 |
| 增强站点没生效 | 检查域名是否精确（`arxiv.org` 会匹配子域名）；刷新页面后重试 |
| 点击图标没自动翻译 | 确认设置里「论文站点点击图标即翻译」开启，且本页还没有译文 |
| 中间有一大段没翻译 | 已修复：首轮翻译期间滚动、批次失败都会自动补翻并重试；更新扩展后刷新页面重翻 |
| 段落末尾没有 💡 | 确认弹窗/设置里「概念解释」开启；该段可能没有被模型判定为需要解释，或开关是翻译后才打开的（可打开开关后重新翻译） |
| 💡 卡片解释不准 | 解释由 AI 按“通俗、打比方”的提示生成，只作阅读辅助；关键概念建议回看原文、公式或 PDF |
| 论文里的图错位 / 文字重叠 | 图是原网站用 SVG + foreignObject 渲染的，插件只翻译图注、不会改动图形内部；可先用无扩展窗口打开同一页对比，或直接看 PDF |

## 已知限制

- 网页翻译处理普通网页正文；PDF 使用独立双栏阅读器。视频字幕、图片 OCR 翻译不支持
- 不翻译 iframe 内的内容
- 整块公式、图表内容和论文表格默认不翻译；行内公式保留原始 MathML 渲染
- 表格单元格可开启翻译，但复杂表格可能被译文撑开
- 目录译文在覆盖模式直接替换文字，双语模式追加在下方
- 覆盖模式隐藏原文会改变页面高度，下方内容位置可能移动
- 增强站点 / 思考模式更慢更贵（输出 token 约为快速模式的数倍）
- 概念解释会额外调用接口（默认每轮最多 20 段，快速模型不思考），解释内容为 AI 生成、仅供参考
- 论文页里的 SVG（foreignObject）图由原网站渲染，插件只翻译图注、不会改动图形；图形本身显示异常时请用无扩展窗口或 PDF 对照

## 仓库说明

- 本仓库不包含任何真实 API Key、Cookie 或个人信息
- `.test-key.txt`、`.crx`、`.pem`、测试生成的截图/页面均已在 `.gitignore` 中排除
- 截图（`docs/screenshots/`）为界面演示，图标由 `tools/gen_icons.py` 生成
