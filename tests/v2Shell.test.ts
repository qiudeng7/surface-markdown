import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { getSearchState } from 'prosemirror-search';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTablePlugins } from '../src/web/blocks/tableView';
import { ViewStateStore, type WebviewStateAdapter } from '../src/web/bridge/viewState';
import { parseMarkdownToDoc } from '../src/web/core/codec';
import { createContextMenu } from '../src/web/shell/contextMenu';
import { createOutlinePanel, extractHeadings } from '../src/web/shell/outline';
import { createSearchBar, createSearchPlugin } from '../src/web/shell/searchBar';

function mountEditor(markdown: string, extraPlugins = [createSearchPlugin()]) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const doc = parseMarkdownToDoc(markdown);
  const state = EditorState.create({
    doc,
    plugins: extraPlugins,
  });
  const view = new EditorView(container, { state });
  return {
    container,
    view,
    cleanup() {
      view.destroy();
      container.remove();
    },
  };
}

afterEach(() => {
  sessionStorage.clear();
  document.body.innerHTML = '';
});

describe('extractHeadings 与 createOutlinePanel 大纲提取与交互', () => {
  it('正确提取多级标题、位置与去重后的 id', () => {
    const doc = parseMarkdownToDoc(
      '# 总览\n\n正文段落\n\n## 安装指南\n\n### 安装指南\n\n#### Deep Section\n',
    );
    const headings = extractHeadings(doc);

    expect(headings).toHaveLength(4);
    expect(headings.map((h) => ({ level: h.level, text: h.text, id: h.id }))).toEqual([
      { level: 1, text: '总览', id: '总览' },
      { level: 2, text: '安装指南', id: '安装指南' },
      { level: 3, text: '安装指南', id: '安装指南-1' },
      { level: 4, text: 'Deep Section', id: 'deep-section' },
    ]);

    for (const heading of headings) {
      const node = doc.nodeAt(heading.pos);
      expect(node?.type.name).toBe('heading');
      expect(node?.textContent).toBe(heading.text);
    }
  });

  it('无标题文档返回空数组且面板显示空状态', () => {
    const { container, view, cleanup } = mountEditor('只有普通段落内容。', []);
    const onToggle = vi.fn();
    const outline = createOutlinePanel(container, {
      getView: () => view,
      initialOpen: true,
      onToggle,
    });

    expect(extractHeadings(view.state.doc)).toEqual([]);
    expect(outline.isOpen()).toBe(true);
    expect(container.querySelector('.sm-outline-empty')?.hasAttribute('hidden')).toBe(false);

    outline.toggle();
    expect(outline.isOpen()).toBe(false);
    expect(onToggle).toHaveBeenCalledWith(false);

    outline.dispose();
    cleanup();
  });

  it('点击大纲标题项将光标移动到对应标题并滚动到视口', () => {
    const { container, view, cleanup } = mountEditor('# 第一章\n\n内容\n\n## 第二章\n\n更多内容', []);
    const outline = createOutlinePanel(container, {
      getView: () => view,
      initialOpen: true,
    });

    const items = container.querySelectorAll<HTMLButtonElement>('.sm-outline-item');
    expect(items).toHaveLength(2);
    expect(items[1].textContent).toBe('第二章');

    const secondHeadingPos = Number(items[1].dataset.pos);
    const headingDom = view.nodeDOM(secondHeadingPos) as HTMLElement | null;
    const scrollSpy = vi.fn();
    if (headingDom) {
      headingDom.scrollIntoView = scrollSpy;
    }

    items[1].click();

    expect(view.state.selection.from).toBe(secondHeadingPos + 1);
    if (headingDom) {
      expect(scrollSpy).toHaveBeenCalled();
    }

    outline.dispose();
    cleanup();
  });
});

describe('createSearchBar 查找替换流程', () => {
  it('支持打开、预填选区、查找计数、上下跳转、区分大小写、正则、替换与 Esc 关闭清理高亮', () => {
    const { container, view, cleanup } = mountEditor('Alpha beta alpha ALPHA beta');
    const searchBar = createSearchBar(container, () => view);

    // 选中 "alpha" 后通过 Ctrl+F 打开，自动填入查找词
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 12, 17)));
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }),
    );

    expect(searchBar.isOpen()).toBe(true);
    const searchInput = container.querySelector<HTMLInputElement>('[data-role="search-input"]')!;
    const replaceInput = container.querySelector<HTMLInputElement>('[data-role="replace-input"]')!;
    const countEl = container.querySelector<HTMLElement>('[data-role="match-count"]')!;
    const caseBtn = container.querySelector<HTMLButtonElement>('[data-option="case-sensitive"]')!;
    const regexBtn = container.querySelector<HTMLButtonElement>('[data-option="regexp"]')!;
    const replaceBtn = container.querySelector<HTMLButtonElement>('[data-action="replace"]')!;
    const replaceAllBtn = container.querySelector<HTMLButtonElement>('[data-action="replace-all"]')!;

    expect(searchInput.value).toBe('alpha');
    // 忽略大小写时匹配 3 处（Alpha, alpha, ALPHA），当前选区在第 2 处
    expect(countEl.textContent).toBe('2 / 3');

    // Enter 跳到下一处（第 3 处 ALPHA）
    searchInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    expect(countEl.textContent).toBe('3 / 3');
    expect(
      view.state.doc.textBetween(view.state.selection.from, view.state.selection.to),
    ).toBe('ALPHA');

    // Shift+Enter 回到上一处（第 2 处 alpha）
    searchInput.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(countEl.textContent).toBe('2 / 3');

    // 开启区分大小写 Aa -> 仅匹配小写 alpha（1 / 1）
    caseBtn.click();
    expect(caseBtn.getAttribute('aria-pressed')).toBe('true');
    expect(countEl.textContent).toBe('1 / 1');

    // 关闭区分大小写，测试无结果
    caseBtn.click();
    searchInput.value = 'nonexistent';
    searchInput.dispatchEvent(new Event('input'));
    expect(countEl.textContent).toBe('No results');

    // 开启正则模式，查找 b[a-z]+ 匹配两处 beta
    regexBtn.click();
    expect(regexBtn.getAttribute('aria-pressed')).toBe('true');
    searchInput.value = 'b[a-z]+';
    searchInput.dispatchEvent(new Event('input'));
    expect(countEl.textContent).toContain('/ 2');

    // 打开替换行，单条替换与全部替换
    searchBar.open(true);
    expect(container.querySelector('.sm-search-replace-row')?.hasAttribute('hidden')).toBe(false);
    searchInput.value = 'beta';
    searchInput.dispatchEvent(new Event('input'));
    replaceInput.value = 'gamma';
    replaceInput.dispatchEvent(new Event('input'));

    // 先定位第一处再单条替换
    searchInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    replaceBtn.click();
    expect(view.state.doc.textContent).toContain('gamma');
    expect(view.state.doc.textContent).toContain('beta');

    // 全部替换剩余 beta
    replaceAllBtn.click();
    expect(view.state.doc.textContent).not.toContain('beta');
    expect(countEl.textContent).toBe('No results');

    // Esc 关闭并清空 prosemirror-search 状态
    searchInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(searchBar.isOpen()).toBe(false);
    expect(getSearchState(view.state)?.query.search).toBe('');

    searchBar.dispose();
    cleanup();
  });

  it('Ctrl+H 直接打开并展开替换行', () => {
    const { container, view, cleanup } = mountEditor('hello world');
    const searchBar = createSearchBar(container, () => view);

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true, cancelable: true }),
    );

    expect(searchBar.isOpen()).toBe(true);
    expect(container.querySelector('.sm-search-replace-row')?.hasAttribute('hidden')).toBe(false);

    searchBar.dispose();
    cleanup();
  });
});

describe('ViewStateStore 视图状态持久化与按文件隔离', () => {
  it('优先使用传入的 Webview state adapter 读写并按 fileName 隔离', () => {
    let internalState: unknown = { existingHostKey: 42 };
    const adapter: WebviewStateAdapter = {
      getState: <T = unknown>() => internalState as T | undefined,
      setState: <T = unknown>(next: T) => {
        internalState = next;
        return next;
      },
    };

    const storeA = new ViewStateStore('docs/a.md', adapter);
    const storeB = new ViewStateStore('docs/b.md', adapter);

    storeA.save({ scrollTop: 320, selectionAnchor: 10, selectionHead: 18, outlineOpen: true });
    storeB.save({ scrollTop: 50, foldedIds: ['sec-1'] });

    expect(storeA.load()).toEqual({
      scrollTop: 320,
      selectionAnchor: 10,
      selectionHead: 18,
      outlineOpen: true,
    });
    expect(storeB.load()).toEqual({
      scrollTop: 50,
      foldedIds: ['sec-1'],
    });
    // 保留 adapter 中原有的其他键
    expect((internalState as Record<string, unknown>).existingHostKey).toBe(42);

    // 增量更新不覆盖已有字段
    storeA.save({ scrollTop: 480 });
    expect(storeA.load()).toEqual({
      scrollTop: 480,
      selectionAnchor: 10,
      selectionHead: 18,
      outlineOpen: true,
    });

    // 清除 A 不影响 B
    storeA.clear();
    expect(storeA.load()).toEqual({});
    expect(storeB.load()).toEqual({
      scrollTop: 50,
      foldedIds: ['sec-1'],
    });
  });

  it('无 Webview adapter 时回退到 sessionStorage 且支持按文件隔离', () => {
    const store1 = new ViewStateStore('readme.md', null);
    const store2 = new ViewStateStore('notes.md', null);

    store1.save({ scrollTop: 120, outlineOpen: false });
    store2.save({ scrollTop: 640, outlineOpen: true, foldedIds: ['intro'] });

    const reloaded1 = new ViewStateStore('readme.md', null);
    const reloaded2 = new ViewStateStore('notes.md', null);

    expect(reloaded1.load()).toEqual({ scrollTop: 120, outlineOpen: false });
    expect(reloaded2.load()).toEqual({ scrollTop: 640, outlineOpen: true, foldedIds: ['intro'] });

    reloaded1.clear();
    expect(new ViewStateStore('readme.md', null).load()).toEqual({});
    expect(new ViewStateStore('notes.md', null).load().scrollTop).toBe(640);
  });
});

describe('createContextMenu 自定义右键菜单', () => {
  it('拦截右键事件弹出菜单，支持格式化、复制为 Markdown、表格条件项与外部点击/Esc 关闭', async () => {
    const { container, view, cleanup } = mountEditor(
      '普通文本\n\n| A | B |\n| --- | --- |\n| 1 | 2 |',
      createTablePlugins(),
    );

    const onSwitchSource = vi.fn();
    const onOpenSearch = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const contextMenu = createContextMenu(container, {
      getView: () => view,
      onSwitchSource,
      onOpenSearch,
    });

    // 1. 光标在普通段落（选中 "普通"）-> 不显示表格菜单项
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 3)));
    container.dispatchEvent(
      new MouseEvent('contextmenu', { clientX: 100, clientY: 120, bubbles: true, cancelable: true }),
    );

    expect(contextMenu.isOpen()).toBe(true);
    expect(contextMenu.element.querySelector('[data-action="format-bold"]')).not.toBeNull();
    expect(contextMenu.element.querySelector('[data-action="table-add-row-after"]')).toBeNull();

    // 点击加粗后菜单关闭并应用 strong mark
    const boldBtn = contextMenu.element.querySelector<HTMLButtonElement>(
      '[data-action="format-bold"]',
    )!;
    boldBtn.click();
    expect(contextMenu.isOpen()).toBe(false);
    expect(
      view.state.doc.rangeHasMark(1, 3, view.state.schema.marks.strong),
    ).toBe(true);

    // 2. 点击复制为 Markdown
    contextMenu.open(100, 120);
    const copyBtn = contextMenu.element.querySelector<HTMLButtonElement>(
      '[data-action="copy-markdown"]',
    )!;
    copyBtn.click();
    expect(writeText).toHaveBeenCalledWith('**普通**');

    // 3. 光标移入表格内 -> 展示表格菜单项并可执行上方/下方插行
    let tableCellPos = -1;
    view.state.doc.descendants((node, pos) => {
      if (tableCellPos === -1 && node.type.name === 'table_cell') {
        tableCellPos = pos + 2;
        return false;
      }
      return true;
    });
    expect(tableCellPos).toBeGreaterThan(0);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, tableCellPos)));

    contextMenu.open(50, 50);
    const addRowBtn = contextMenu.element.querySelector<HTMLButtonElement>(
      '[data-action="table-add-row-after"]',
    );
    expect(addRowBtn).not.toBeNull();
    addRowBtn!.click();

    let tableNodeRows = 0;
    view.state.doc.forEach((child) => {
      if (child.type.name === 'table') {
        tableNodeRows = child.childCount;
      }
    });
    expect(tableNodeRows).toBe(3);

    // 4. 点击外部关闭
    contextMenu.open(50, 50);
    expect(contextMenu.isOpen()).toBe(true);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(contextMenu.isOpen()).toBe(false);

    // 5. 按 Esc 关闭
    contextMenu.open(50, 50);
    expect(contextMenu.isOpen()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(contextMenu.isOpen()).toBe(false);

    // 6. 实用回调触发
    contextMenu.open(50, 50);
    contextMenu.element.querySelector<HTMLButtonElement>('[data-action="open-search"]')!.click();
    expect(onOpenSearch).toHaveBeenCalledTimes(1);

    contextMenu.open(50, 50);
    contextMenu.element.querySelector<HTMLButtonElement>('[data-action="switch-source"]')!.click();
    expect(onSwitchSource).toHaveBeenCalledTimes(1);

    contextMenu.dispose();
    cleanup();
  });
});
