# 语境翻译 · Context Translate

<p align="center"><img src="docs/screenshots/logo.png" width="340" alt="logo" /></p>

一个**自带 API Key** 的 Chrome 双语翻译扩展，浅色白粉界面。

- **默认快速翻译**：不分析语境、不开启思考，只看当前可视区，速度快、费用低
- **增强站点**：把你常看的论文/专业站点加入列表，自动启用「语境分析 + 思考模式」，译文更准
- **划词翻译**：选中任意文字，点旁边的「译」气泡即可翻译并复制
- **论文站点点击即翻译**：在 arXiv / DOI 等论文页或增强站点，点扩展图标就自动开始

> 翻译能力走你自己的 DeepSeek（或任意 OpenAI 兼容）账号，Key 只保存在本机浏览器，不会上传到任何第三方仓库或服务。

## 预览

| 弹窗（快速模式） | 弹窗（增强站点） |
|---|---|
| ![popup fast](docs/screenshots/popup-fast.png) | ![popup paper](docs/screenshots/popup-paper.png) |

| 设置页 | 划词翻译 |
|---|---|
| ![options](docs/screenshots/options.png) | ![selection](docs/screenshots/selection.png) |

![翻译效果](docs/screenshots/translation.png)

## 功能特性

- **两种翻译模式**
  - 快速：不语境、不思考，成本最低
  - 增强站点：自动「语境分析 + 思考模式」，术语和语气更统一
- **可视区优先**：只翻当前屏幕，滚动自动继续；也可改为整页
- **显示方式可拆**：正文 / 标题分别设置「覆盖原文」或「双语对照」，切换立即生效
- **隐藏原文开关**：快速模式默认隐藏原文，语境/增强模式默认双语对照
- **划词翻译**：选中文字 → 粉色「译」气泡 → 译文卡片（含原文、复制、Esc 关闭）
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

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）
2. 右上角开启 **开发者模式**
3. 点 **加载已解压的扩展程序**，选择本仓库目录（包含 `manifest.json` 的那一层）
4. 首次安装会自动打开设置页；没有的话点扩展图标 → 设置

> 从源码加载，Chrome 商店之外无法一键安装；后续更新代码后在扩展页点刷新 ↻ 即可。

## 配置 API Key

1. 打开 <https://platform.deepseek.com/api_keys> 注册并创建 Key（`sk-...`）
2. 充值少量金额（几元即可用很久）
3. 扩展设置页填入 Key → 保存 → 点「测试连接」

支持任意 OpenAI 兼容接口：把「API 接口地址」改成对应 base URL（如 `https://api.openai.com/v1`），模型名相应修改即可。

## 使用

### 弹窗

- **翻译本页 / 停止 / 继续翻译**：按当前模式翻译可视区
- **隐藏译文**：切换译文显示；隐藏时恢复原文
- **重新翻译**：清空本页旧译文重新跑
- **本站 加入增强**：一键把当前域名加入增强站点
- **隐藏原文**：快速模式默认隐藏，其他模式默认双语对照；手动切换后记住选择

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
├── content.js             # 正文抽取、语境分析、翻译渲染、划词翻译
├── content.css            # 译文/覆盖/动画/划词卡片样式
├── popup.html / popup.js  # 工具栏弹窗
├── options.html / options.js  # 设置页
├── shared.js              # 默认配置（background / options 共用）
├── icons/                 # 16 / 48 / 128 图标（tools/gen_icons.py 生成）
├── docs/screenshots/      # README 截图
├── tools/
│   └── gen_icons.py       # 图标生成脚本（Pillow）
└── test/                  # 页面级/端到端测试（生成物被 gitignore）
    ├── unit.html / harness.html / run-tests.ps1
    ├── test-background.js
    ├── enhanced.html / enhanced-test.js
    ├── selection.html / selection-test.js
    ├── title-offscreen-test.js
    ├── real-api-test.js
    ├── make-paper-fixture.js / paper-test.js / paper-real-test.js
    ├── popup-preview.js / options-preview.js / pending-preview.js / screenshot.js
```

## 开发与测试

依赖：Node.js（18+）、Chrome、可选 Python 3 + Pillow（生成图标）。

```powershell
# 后台单元测试（无需 Chrome）
node test/test-background.js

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

# 生成弹窗/设置页/翻译中截图（输出到 test/，已被 gitignore）
node test/popup-preview.js
node test/options-preview.js
node test/pending-preview.js
node test/screenshot.js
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

已知通过情况：后台单元测试 26/26、页面测试 15/15、增强站点 12/12、划词 8/8、屏幕外标题 4/4；manifest 用 Chrome 自带 `--pack-extension` 验证通过。

## 常见问题

| 现象 | 处理 |
|---|---|
| 点了没反应 / 提示未配置 Key | 设置页填写 Key，点「测试连接」 |
| `API 401` | Key 错误或已删除 |
| `API 402` / 余额不足 | 去平台充值 |
| `API 400 response_format` | 已自动降级；仍报错可关闭设置里的 JSON 模式 |
| 快捷键无效 | `chrome://extensions/shortcuts` 检查冲突或改键；Ctrl+R 等保留键不可绑定 |
| 更新后样式混排 | 点「重新翻译」或刷新页面，新版本会自动清理旧格式译文 |
| 页面提示无法注入 | `chrome://`、扩展商店、PDF 阅读器等页面不支持 |
| 增强站点没生效 | 检查域名是否精确（`arxiv.org` 会匹配子域名）；刷新页面后重试 |
| 点击图标没自动翻译 | 确认设置里「论文站点点击图标即翻译」开启，且本页还没有译文 |
| 中间有一大段没翻译 | 已修复：首轮翻译期间滚动、批次失败都会自动补翻并重试；更新扩展后刷新页面重翻 |
| 论文里的图错位 / 文字重叠 | 图是原网站用 SVG + foreignObject 渲染的，插件只翻译图注、不会改动图形内部；可先用无扩展窗口打开同一页对比，或直接看 PDF |

## 已知限制

- 只处理普通网页正文，不含 PDF 文件、视频字幕、图片翻译
- 不翻译 iframe 内的内容
- 整块公式、图表内容和论文表格默认不翻译；行内公式保留原始 MathML 渲染
- 表格单元格可开启翻译，但复杂表格可能被译文撑开
- 目录译文在覆盖模式直接替换文字，双语模式追加在下方
- 覆盖模式隐藏原文会改变页面高度，下方内容位置可能移动
- 增强站点 / 思考模式更慢更贵（输出 token 约为快速模式的数倍）
- 论文页里的 SVG（foreignObject）图由原网站渲染，插件只翻译图注、不会改动图形；图形本身显示异常时请用无扩展窗口或 PDF 对照

## 仓库说明

- 本仓库不包含任何真实 API Key、Cookie 或个人信息
- `.test-key.txt`、`.crx`、`.pem`、测试生成的截图/页面均已在 `.gitignore` 中排除
- 截图（`docs/screenshots/`）为界面演示，图标由 `tools/gen_icons.py` 生成
