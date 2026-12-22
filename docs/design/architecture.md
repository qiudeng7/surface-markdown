# surface-markdown 架构设计

计划开发一个 vscode markdown 编辑器插件

## 起因

我的开发模式基本是远程到开发服务器上进行开发，传统的markdown编辑器一般不带远程编辑功能，vscode或者一些终端编辑器用起来也不够舒服。

现有的 vscode markdown 编辑器插件没有一个能同时解决这两个问题：

1. 编辑器快捷键手感与 VSCode 默认编辑器快捷键手感不一致
2. 直接把静态网页直接塞进 Webview，背景配色写死，切了暗色主题依然刺眼，不适配 vscode 主题

vscode 新出的 markdown 编辑器倒是能同时解决，但是用起来也不舒服。


因此我启动了这个项目，命名为`surface-markdown`，同时还要照顾开发体验，能够 Remote SSH 环境下边开发边用。

## 开发体验

如何做到 Remote SSH 环境下边开发边用？直接在 vscode-server 所在的开发服务器一次性安装构建出来的插件，然后插件目录链接替换到项目的构建目录，这样每次重新构建 host 层就只需要 reload window 即可，并且 host 侧尽量只做接口透传，大部分功能都在前端实现。


## 整体架构

整个项目在运行形态上拆成两个并列单元：**`host`（VSCode 薄壳）** 和 **`web`（编辑器主体）**。两者不是上下级业务分层，而是**加载与被加载**的关系：`host` 运行在 24g 的 Extension Host 中，负责加载构建好的 `dist/web` 静态产物并透传 VSCode 能力；真正承载编辑器复杂度的结构全部收在 **`web` 内部**，按 6 个子域自上而下组织。

![surface-markdown 整体架构图](images/system-architecture.svg)

- **Webview 加载器（host）**：拼装内联 `--vscode-editor-background` 底色的零白屏首屏 HTML，直接加载 `dist/web/` 构建产物并附带缓存版本号，重新构建后刷新 Webview 即生效，无需常驻开发服务器。
- **VSCode 能力透传（host）**：实现 `CustomTextEditorProvider`，围绕唯一持久化事实源 `TextDocument` 透传读写与外部变更、同步插件配置、处理图片落盘与 URI 转换、打开工作区文件或外链，以及一键切回原生源码视图。
- **通信与同步（web）**：包含 `Host 桥接`、`文档同步` 与 `视图状态`，隔离 VSCode `postMessage` 依赖，负责增量写回、`rev` 防回环以及切 Tab 后的滚动/光标/折叠恢复。
- **交互外壳（web）**：包含 `主题与配色`、`查找替换` 与 `大纲与菜单`，负责贴合 VSCode 主题变量、提供悬浮查找替换条、文档大纲、自定义右键菜单与切源码入口。
- **VSCode 手感（web）**：编辑行为的核心层，包含 `键位与命令`、`成对包裹`、`中英文分词`、`实时输入规则` 与 `剪贴板与拖放`，全面对齐 VSCode 编辑肌肉记忆。
- **富块子系统（web）**：承载复杂块级节点的独立视图与交互，包含 `代码块子编辑器`、`表格子系统`、`媒体与链接解析` 与 `标题与列表折叠`。
- **数据与语法（web）**：纯模块，包含 `Schema`、`MD 编解码` 与 `原始语法保真`，负责文档模型定义、AST 解析、低 diff 序列化以及 Frontmatter/内嵌 HTML 原样透传。
- **编辑内核（web）**：纯模块，包含 `裸 ProseMirror`、`历史与脏态` 与 `安全净化`，承接浏览器 `contenteditable`、中文 IME 合成、选区、撤销栈保存点对齐与 HTML/链接安全清洗。

## host：薄壳与协议透传

`host` 刻意保持极薄（几百行代码），只做 VSCode API 适配与静态产物加载，不碰任何 Markdown 语法、富文本状态或快捷键逻辑。只要业务逻辑不漏进 `host`，日常只改 `web` 重建后刷新 Webview 即可生效。

**host ↔ web 协议契约（`shared/protocol.ts`）**：

| 方向 | 消息类型 | 职责 |
| --- | --- | --- |
| host → web | `doc:init` / `doc:externalUpdate` | 下发初始全文或外部变更后的最新 Markdown 文本，携带当前 `rev` |
| host → web | `config:update` | 用户修改主题模式、字体、阅读宽度等设置后即时下发，免刷新生效 |
| web → host | `webview:ready` | 前端挂载完成，请求首次文档与配置下发 |
| web → host | `doc:edit` | 前端节流后的最新 Markdown 文本与本地 `rev`，由 host 写入 `TextDocument` |
| web → host | `asset:resolve` / `asset:save` | 将相对图片路径转为可读 Webview URI，或将粘贴/拖入的图片落盘并返回相对路径 |
| web → host | `link:open` / `view:switchSource` | 通过 VSCode 打开工作区相对文件或外链，或一键切回原生源码编辑器 |

**host 能力边界**：

- **负责**：`TextDocument` 生命周期与持久化、配置读取与变更推送、零白屏首屏 HTML 拼装、加载本地 `dist/web/` 构建产物、图片落盘与 URI 转换、文件/链接跳转。
- **不负责**：任何 Markdown 解析与序列化、富文本状态管理、快捷键判断、主题样式计算。

## web：六个子域职责拆解

`web` 按“外层接入与界面 → 中层编辑行为与富块交互 → 底层纯数据与编辑内核”自上而下分层，各子域职责如下：

- **通信与同步**：
  - `Host 桥接` 把 `acquireVsCodeApi().postMessage` 封装为强类型事件与请求-响应接口；替换成内存 Mock 后，整套 `web` 就能脱离 VSCode 在普通浏览器和单测里独立跑通。
  - `文档同步` 围绕唯一持久化事实源 `TextDocument` 工作：本地编辑按块缓存并节流写回，收到 `doc:externalUpdate` 时通过内容哈希和递增 `rev` 区分“自身写回”与“外部修改”，避免光标跳动或打断中文 IME。
  - `视图状态` 借助 Webview state 持久化滚动位置、光标与折叠状态，切走 Tab 再切回来时现场不丢。

- **交互外壳**：
  - `主题与配色` 配合 `host` 首屏内联的 `--vscode-editor-background` 实现零白屏；默认 `follow-vscode` 直接透传 `--vscode-*` 变量，也支持通过配置切为固定亮/暗色或自定义覆盖，并监听 `body` 主题类名同步切换代码块高亮配色。
  - `查找替换` 提供贴近 VSCode 右上角风格的悬浮条，底层驱动跨节点正则/大小写检索、高亮装饰（Decoration）与单条/全部替换。
  - `大纲与菜单` 负责长文档标题大纲跳转、接管浏览器默认右键菜单（提供格式化/表格/切源码等实用项）以及顶部轻量切源码入口。

- **VSCode 手感（编辑行为层）**：
  - `键位与命令` 是 100% 自研的 VSCode 风格快捷键表，彻底绕开第三方框架的默认键位束缚：空选区 `Ctrl+C/X` 整块复制剪切、`Alt+Up/Down` 移动块、`Shift+Alt+Up/Down` 复制块、`Ctrl+Shift+K` 删块、`Ctrl+Enter` / `Ctrl+Shift+Enter` 上下插段、`Ctrl+L` 选块、`Tab/Shift+Tab` 缩进、`Ctrl+Z/Shift+Z/Y` 撤销重做。
  - `成对包裹` 在选中文字后敲 `*`、`` ` ``、`(`、`[`、`"` 时自动包裹选区而非覆盖删除。
  - `中英文分词` 基于 `Intl.Segmenter` 接管 `Ctrl+Left/Right`、`Ctrl+Backspace/Delete` 与双击选词，避免浏览器默认把一整句中文当成一个词删掉。
  - `实时输入规则` 负责 `# `、`- `、`- [ ] `、```` ``` ````、`**字**` 等实时语法转换，并严格避让中文 IME 拼音合成态。
  - `剪贴板与拖放` 处理 Markdown 粘贴自动解析、网页脏 HTML 清洗、截图 `Ctrl+V` 或拖入图片经 `host` 落盘插入，以及复制时同时写入 Markdown 与 HTML 双格式。

- **富块子系统（复杂节点视图）**：
  - `代码块子编辑器` 独立处理块内交互：语言选择、主题联动高亮、`Ctrl+A` 局部全选当前块、回车延续缩进、括号配对与脱离代码块快捷键。
  - `表格子系统` 负责单元格内方向键与 `Tab / Shift+Tab` 跳格、列对齐、行列增删与跨格选区。
  - `媒体与链接解析` 渲染工作区相对路径图片/SVG（含失效占位与预览），并对齐 VSCode 交互：普通点击放光标编辑文字，`Ctrl+Click` 才经 `host` 打开外链或跳转相对 `.md`/代码文件。
  - `标题与列表折叠` 支持按标题层级和嵌套列表折叠内容，以及任务列表 `- [ ] / - [x]` 直接点击勾选。

- **数据与语法（纯模块）**：
  - `Schema` 定义编辑器唯一的文档树节点与行内标记模型，所有编辑命令、编解码与 NodeView 均围绕它协作。
  - `MD 编解码` 负责 `Markdown ↔ Document` 双向转换，序列化坚持“低 diff 原则”，尽量保留原文列表符号、空行与缩进习惯，避免改一个错别字在 git 里带出几十行格式噪音。
  - `原始语法保真` 专门处理 YAML Frontmatter、内嵌 HTML（如 `<details>`、`<img>`、`<!-- 注释 -->`）和引用式链接，无法可视化展开的语法一律原样透传保留，绝不破坏原文件。

- **编辑内核（纯模块）**：
  - `裸 ProseMirror` 仅引入底层包（`prosemirror-model`、`state`、`view`、`history`），不套 Tiptap 也不套 Milkdown——借它吞掉 `contenteditable`、中文 IME、选区同步与事务模型的浏览器脏活，同时保留 100% 的键位与 Schema 控制权。
  - `历史与脏态` 将 ProseMirror 撤销栈与 VSCode `TextDocument` 保存点对齐，保证撤销回保存点时脏标记 `*` 正确消失。
  - `安全净化` 对粘贴进来的外部 HTML、内嵌原始 HTML 与危险链接协议（如 `javascript:`）做白名单清洗。

## 边界约束与分期范围

- **并列通信，契约收口**：`host` 与 `web` 仅通过 `shared/protocol.ts` 共享纯类型定义，跨进程消息变更在编译期暴露。
- **web 内部严格单向依赖**：`通信与同步 / 交互外壳 → VSCode 手感 → 富块子系统 → 数据与语法 / 编辑内核`；底层纯模块不感知 VSCode 与 `postMessage`，可脱离宿主直接运行 Vitest 单测。
- **单一事实源**：持久化文本只认 VSCode `TextDocument`，运行时编辑态只认 ProseMirror `EditorState`，配置只认 Workspace Configuration。
- **分期落地**：
  - **第一版（可用闭环）**：`host` 加载器与能力透传、`Host 桥接`、`文档同步`、`主题与配色`、`键位与命令`、`成对包裹`、`实时输入规则`、`代码块`/`表格`/`图片链接`/`任务列表` 基础交互、`Schema + MD 编解码 + 原始语法保真`、`裸 ProseMirror + 历史脏态 + 安全净化`。
  - **第二版（打磨增强）**：`查找替换`、`中英文分词`、`剪贴板图片落盘`、`视图状态持久化`、`大纲与右键菜单`、`标题与列表折叠`。

## 技术选型

原则是**只借无侵入的原子零件，不交出键位与 UI 控制权**：

- **编辑内核**：裸 `prosemirror-model / state / view / history / gapcursor / dropcursor`
- **MD 编解码与保真**：`unified` + `remark-parse` + `remark-gfm` + `remark-frontmatter` + `remark-stringify`
- **代码块子编辑器**：`Monaco Editor`（全局单实例池 + `colorize` 静态同源高亮 + 零 Worker `basic-languages` 裁剪 + 滚轮穿透与高度自适应）
- **表格与查找引擎**：`prosemirror-tables`、`prosemirror-search`
- **安全与分词**：`dompurify`、浏览器原生 `Intl.Segmenter`
- **交互外壳与构建**：纯 TypeScript + DOM（无前端框架），`esbuild`（host）+ `vite`（web）+ `@vscode/vsce`
