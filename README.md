# surface-markdown

VSCode 原生手感与主题融合的真所见即所得（WYSIWYG）Markdown 编辑器插件。

## 核心特性

- **真 WYSIWYG + 自研 VSCode 键位**：基于裸 ProseMirror 内核，不绑第三方上层框架键位，完整对齐 VSCode 行/块编辑快捷键与选区成对包裹。
- **零白屏与主题跟随**：首屏内联 `--vscode-editor-background`，支持 `follow-vscode`、`light`、`dark`、`custom` 四种主题模式实时切换。
- **Monaco 单实例池代码块**：未聚焦态使用 Monaco `colorize` 静态同源高亮，聚焦态按需切入全局唯一 Monaco 实例（零 Worker 裁剪、高度自适应、滚轮穿透）。
- **低 diff 保真编解码**：基于 `remark` 完整支持标准 Markdown、GFM 表格/任务列表、YAML Frontmatter 与块级 Raw HTML 原样透传。

## 开发与构建

```bash
npm run typecheck
npm run test
npm run build
npm run package
```

详细架构与模块边界见 [架构设计文档](docs/design/architecture.md)。
