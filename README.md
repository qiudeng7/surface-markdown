# surface-markdown

一个 VSCode 所见即所得（WYSIWYG）Markdown 编辑器插件，我绝望地发现没有任何现有产品能支持远程编辑的同时还有以下功能，所以 vibe 出了这个 ai slop。

- WYSIWYG + vscode 快捷键
- 跟随 vscode 主题配色
- 代码块使用 Monaco 编辑器（编辑代码快的时候和 vscode 体验一致）

![](./system-architecture.svg)

## quickstart

1. 前往 [GitHub Releases](https://github.com/qiudeng7/surface-markdown/releases) 下载最新版本的 `surface-markdown-*.vsix`。
2. 在 VSCode 中安装（任选其一）：
   - **界面安装**：打开扩展面板（`Ctrl+Shift+X`）→ 点击右上角 `...` → **从 VSIX 安装...（Install from VSIX...）**，选择刚下载的 `.vsix` 文件。Remote SSH 场景下直接选择本地文件即可，VSCode 会自动安装到远端。
   - **命令行安装**：
     ```bash
     code --install-extension surface-markdown-<version>.vsix
     ```
3. 右键任意 `.md` 文件 → **打开方式...（Open With...）** → 选择 **Surface Markdown**（可在该菜单底部设为 `.md` 默认编辑器）。
## 开发体验

如何做到 Remote SSH 环境下边开发边用？直接在 vscode-server 所在的开发服务器一次性安装构建出来的插件，然后插件目录链接替换到项目的构建目录，这样每次重新构建 host 层就只需要 reload window 即可，并且 host 侧尽量只做接口透传，大部分功能都在前端实现。