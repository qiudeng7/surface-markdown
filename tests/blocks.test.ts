import { describe, expect, it, vi } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { markdownSchema } from '../src/web/core/schema';
import {
  MonacoCodePool,
  SUPPORTED_LANGUAGES,
  normalizeMonacoLanguage,
  type MonacoAttachOptions,
} from '../src/web/blocks/monacoPool';
import { createCodeBlockNodeView } from '../src/web/blocks/codeBlockView';
import {
  addColumnAfter,
  addRowAfter,
  createTablePlugins,
  deleteColumn,
  deleteRow,
  deleteTable,
} from '../src/web/blocks/tableView';
import { createImageNodeView, createLinkClickPlugin } from '../src/web/blocks/mediaLink';
import { createTaskItemNodeView } from '../src/web/blocks/taskList';

function createTableDoc() {
  const { doc, table, table_row, table_cell, paragraph } = markdownSchema.nodes;
  const makeCell = (text: string) => table_cell.create(null, paragraph.create(null, markdownSchema.text(text)));
  return doc.create(null, [
    table.create(null, [
      table_row.create(null, [makeCell('A1'), makeCell('B1')]),
      table_row.create(null, [makeCell('A2'), makeCell('B2')]),
    ]),
  ]);
}

function getCurrentCellText(view: EditorView): string {
  const { $from } = view.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === 'table_cell' || node.type.name === 'table_header') {
      return node.textContent;
    }
  }
  return '';
}

describe('normalizeMonacoLanguage 与 MonacoCodePool', () => {
  it('将常见语言简写与大小写正确映射到 Monaco 语言 ID', () => {
    expect(normalizeMonacoLanguage('ts')).toBe('typescript');
    expect(normalizeMonacoLanguage('TSX')).toBe('typescript');
    expect(normalizeMonacoLanguage('js')).toBe('javascript');
    expect(normalizeMonacoLanguage('sh')).toBe('shell');
    expect(normalizeMonacoLanguage('bash')).toBe('shell');
    expect(normalizeMonacoLanguage('yml')).toBe('yaml');
    expect(normalizeMonacoLanguage('yaml')).toBe('yaml');
    expect(normalizeMonacoLanguage('md')).toBe('markdown');
    expect(normalizeMonacoLanguage('py')).toBe('python');
    expect(normalizeMonacoLanguage('rs')).toBe('rust');
    expect(normalizeMonacoLanguage('go')).toBe('go');
    expect(normalizeMonacoLanguage('cpp')).toBe('cpp');
    expect(normalizeMonacoLanguage('json')).toBe('json');
    expect(normalizeMonacoLanguage('html')).toBe('html');
    expect(normalizeMonacoLanguage('css')).toBe('css');
    expect(normalizeMonacoLanguage('sql')).toBe('sql');
    expect(normalizeMonacoLanguage('dockerfile')).toBe('dockerfile');
  });

  it('空字符串与未知语言兜底返回 plaintext，且暴露支持语言列表', () => {
    expect(normalizeMonacoLanguage('')).toBe('plaintext');
    expect(normalizeMonacoLanguage('   ')).toBe('plaintext');
    expect(normalizeMonacoLanguage('unknown-lang-xyz')).toBe('plaintext');
    expect(SUPPORTED_LANGUAGES).toContain('typescript');
    expect(SUPPORTED_LANGUAGES).toContain('plaintext');
  });

  it('colorize 在 jsdom 环境下安全返回高亮或转义后的 HTML', async () => {
    const pool = new MonacoCodePool();
    const html = await pool.colorize('const x = a < b;', 'ts');
    expect(html).toContain('const');
    expect(html).toContain('&lt;');
    pool.dispose();
  });
});

describe('createTablePlugins 表格跳格与行列命令', () => {
  it('Tab 依次跳格，末格自动新增行并跳入新行首格，Shift-Tab 回跳', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const state = EditorState.create({
      doc: createTableDoc(),
      plugins: createTablePlugins(),
    });
    const view = new EditorView(container, { state });

    // 光标定位到第一个单元格 A1
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4)));
    expect(getCurrentCellText(view)).toBe('A1');

    const pressTab = (shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey,
        bubbles: true,
        cancelable: true,
      });
      view.dom.dispatchEvent(event);
    };

    pressTab();
    expect(getCurrentCellText(view)).toBe('B1');

    pressTab();
    expect(getCurrentCellText(view)).toBe('A2');

    pressTab();
    expect(getCurrentCellText(view)).toBe('B2');
    expect(view.state.doc.firstChild?.childCount).toBe(2);

    // 最后一个单元格按 Tab 自动新增第 3 行并跳入新行首格
    pressTab();
    expect(view.state.doc.firstChild?.childCount).toBe(3);
    expect(getCurrentCellText(view)).toBe('');

    // Shift-Tab 回到 B2
    pressTab(true);
    expect(getCurrentCellText(view)).toBe('B2');

    view.destroy();
    container.remove();
  });

  it('导出的表格增删行列与删表命令正常工作', () => {
    let state = EditorState.create({
      doc: createTableDoc(),
      plugins: createTablePlugins(),
    });
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 4)));

    const applyCmd = (cmd: typeof addRowAfter) =>
      cmd(state, (tr) => {
        state = state.apply(tr);
      });

    expect(applyCmd(addRowAfter)).toBe(true);
    expect(state.doc.firstChild?.childCount).toBe(3);

    expect(applyCmd(deleteRow)).toBe(true);
    expect(state.doc.firstChild?.childCount).toBe(2);

    expect(applyCmd(addColumnAfter)).toBe(true);
    expect(state.doc.firstChild?.firstChild?.childCount).toBe(3);

    expect(applyCmd(deleteColumn)).toBe(true);
    expect(state.doc.firstChild?.firstChild?.childCount).toBe(2);

    expect(applyCmd(deleteTable)).toBe(true);
    expect(state.doc.firstChild?.type.name).not.toBe('table');
  });
});

describe('createLinkClickPlugin 链接点击行为', () => {
  it('普通点击不打开链接，Ctrl+Click 与 Cmd+Click 才触发 onOpenLink', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const onOpenLink = vi.fn();
    const linkMark = markdownSchema.marks.link.create({ href: 'https://example.com/docs' });
    const doc = markdownSchema.nodes.doc.create(null, [
      markdownSchema.nodes.paragraph.create(null, [markdownSchema.text('文档链接', [linkMark])]),
    ]);

    const view = new EditorView(container, {
      state: EditorState.create({
        doc,
        plugins: [createLinkClickPlugin(onOpenLink)],
      }),
    });

    const anchor = container.querySelector('a');
    expect(anchor).not.toBeNull();

    // 普通点击
    anchor!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(onOpenLink).not.toHaveBeenCalled();

    // Ctrl+Click
    anchor!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }),
    );
    expect(onOpenLink).toHaveBeenCalledTimes(1);
    expect(onOpenLink).toHaveBeenCalledWith('https://example.com/docs');

    // Cmd+Click (macOS)
    anchor!.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }),
    );
    expect(onOpenLink).toHaveBeenCalledTimes(2);
    expect(onOpenLink).toHaveBeenLastCalledWith('https://example.com/docs');

    view.destroy();
    container.remove();
  });
});

describe('createTaskItemNodeView 任务列表勾选交互', () => {
  it('仅对任务项渲染 checkbox，点击后切换 list_item.attrs.checked', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const { doc, bullet_list, list_item, paragraph } = markdownSchema.nodes;
    const documentNode = doc.create(null, [
      bullet_list.create(null, [
        list_item.create({ checked: null }, paragraph.create(null, markdownSchema.text('普通列表项'))),
        list_item.create({ checked: false }, paragraph.create(null, markdownSchema.text('待办任务'))),
      ]),
    ]);

    const view = new EditorView(container, {
      state: EditorState.create({ doc: documentNode }),
      nodeViews: {
        list_item: createTaskItemNodeView(),
      },
    });

    const items = container.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('input[type="checkbox"]')).toBeNull();

    const checkbox = items[1].querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    expect(checkbox).not.toBeNull();
    expect(checkbox!.checked).toBe(false);

    // 首次点击：false -> true
    checkbox!.click();
    const listAfterFirstClick = view.state.doc.firstChild!;
    expect(listAfterFirstClick.child(1).attrs.checked).toBe(true);
    expect(checkbox!.checked).toBe(true);

    // 再次点击：true -> false
    checkbox!.click();
    const listAfterSecondClick = view.state.doc.firstChild!;
    expect(listAfterSecondClick.child(1).attrs.checked).toBe(false);
    expect(checkbox!.checked).toBe(false);

    view.destroy();
    container.remove();
  });
});

describe('createImageNodeView 图片异步解析与失效占位', () => {
  it('外链直接加载，相对路径异步解析为 Webview URI，失败时展示失效占位', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const resolveAsset = vi.fn(async (src: string) => {
      if (src === './images/arch.png') {
        return 'vscode-webview-resource://host/images/arch.png';
      }
      return null;
    });

    const { doc, paragraph, image } = markdownSchema.nodes;
    const documentNode = doc.create(null, [
      paragraph.create(null, [
        image.create({ src: 'https://example.com/logo.png', alt: 'Logo' }),
        image.create({ src: './images/arch.png', alt: '架构图' }),
        image.create({ src: './images/missing.png', alt: '缺失图' }),
      ]),
    ]);

    const view = new EditorView(container, {
      state: EditorState.create({ doc: documentNode }),
      nodeViews: {
        image: createImageNodeView(resolveAsset),
      },
    });

    // 等待异步 resolveAsset Promise 完成
    await Promise.resolve();
    await Promise.resolve();

    const wrappers = container.querySelectorAll('.sm-image-wrapper');
    expect(wrappers).toHaveLength(3);

    // 1. 外链直接加载，不调 resolveAsset
    const remoteImg = wrappers[0].querySelector('img') as HTMLImageElement;
    expect(remoteImg.getAttribute('src')).toBe('https://example.com/logo.png');

    // 2. 相对路径异步解析成功
    const localImg = wrappers[1].querySelector('img') as HTMLImageElement;
    expect(localImg.getAttribute('src')).toBe('vscode-webview-resource://host/images/arch.png');

    // 3. 解析返回 null 时展示失效占位并包含 alt 与原始 src
    const fallback = wrappers[2].querySelector('.sm-image-fallback') as HTMLElement;
    expect(fallback.style.display).not.toBe('none');
    expect(fallback.textContent).toContain('缺失图');
    expect(fallback.textContent).toContain('./images/missing.png');

    expect(resolveAsset).toHaveBeenCalledTimes(2);
    expect(resolveAsset).toHaveBeenCalledWith('./images/arch.png');
    expect(resolveAsset).toHaveBeenCalledWith('./images/missing.png');

    view.destroy();
    container.remove();
  });
});

describe('createCodeBlockNodeView 代码块视图与退出交互', () => {
  it('渲染静态高亮，点击切入 Monaco 回写文档，并在文末 onExitDown 自动插段', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    let attachedOpts: MonacoAttachOptions | null = null;
    const mockPool = {
      colorize: vi.fn(async (code: string) => `<span class="tok">${code}</span>`),
      attach: vi.fn((_el: HTMLElement, opts: MonacoAttachOptions) => {
        attachedOpts = opts;
      }),
      detach: vi.fn(),
      updateLanguage: vi.fn(),
      updateCode: vi.fn(),
    } as unknown as MonacoCodePool;

    const { doc, code_block } = markdownSchema.nodes;
    const documentNode = doc.create(null, [
      code_block.create({ language: 'ts' }, markdownSchema.text('const a = 1;')),
    ]);

    const view = new EditorView(container, {
      state: EditorState.create({ doc: documentNode }),
      nodeViews: {
        code_block: createCodeBlockNodeView(mockPool),
      },
    });

    await Promise.resolve();
    const staticPre = container.querySelector('.sm-code-static') as HTMLElement;
    expect(staticPre.innerHTML).toContain('const a = 1;');

    // 点击正文区切入 Monaco
    const bodyEl = container.querySelector('.sm-code-body') as HTMLElement;
    bodyEl.click();
    expect(mockPool.attach).toHaveBeenCalledTimes(1);
    expect(attachedOpts).not.toBeNull();

    // 模拟 Monaco 修改代码并写回 ProseMirror
    attachedOpts!.onChange('const a = 2;');
    expect(view.state.doc.firstChild?.textContent).toBe('const a = 2;');

    // 打开自定义语言弹出选择器并切换为 python
    const langBtn = container.querySelector('.sm-code-lang-btn') as HTMLButtonElement;
    langBtn.click();
    const pythonOpt = document.querySelector(
      '.sm-code-lang-option[data-lang="python"]',
    ) as HTMLButtonElement;
    expect(pythonOpt).not.toBeNull();
    pythonOpt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(view.state.doc.firstChild?.attrs.language).toBe('python');

    // 在文档末尾的代码块按 ArrowDown 触发 onExitDown，自动在其后插入空段落
    expect(view.state.doc.childCount).toBe(1);
    attachedOpts!.onExitDown?.();
    expect(mockPool.detach).toHaveBeenCalledTimes(1);
    expect(view.state.doc.childCount).toBe(2);
    expect(view.state.doc.lastChild?.type.name).toBe('paragraph');

    view.destroy();
    container.remove();
  });
});
