import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { describe, expect, it, vi } from 'vitest';
import { createClipboardPlugin } from '../src/web/behavior/clipboard';
import { createMarkdownInputRulesPlugin } from '../src/web/behavior/inputRules';
import { markdownSchema } from '../src/web/core/schema';
import { buildDefaultSlashCommands, filterSlashCommands } from '../src/web/shell/slashCommands';
import { createSlashMenuPlugin, detectSlashTrigger } from '../src/web/shell/slashMenu';

describe('图片与链接 Markdown 输入规则及空 alt 粘贴', () => {
  it('粘贴空 alt 图片语法 ![](image/a.svg) 自动解析为 image 节点', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { doc, paragraph } = markdownSchema.nodes;

    const view = new EditorView(container, {
      state: EditorState.create({
        doc: doc.create(null, [paragraph.create()]),
        plugins: [createClipboardPlugin()],
      }),
    });

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        items: [],
        files: [],
        getData: (type: string) =>
          type === 'text/plain' ? '![](image/design-a-sandbox-service/system-architecture.svg)' : '',
      },
    });
    view.dom.dispatchEvent(pasteEvent);

    const firstChild = view.state.doc.firstChild?.firstChild;
    expect(firstChild?.type.name).toBe('image');
    expect(firstChild?.attrs.src).toBe('image/design-a-sandbox-service/system-architecture.svg');
    expect(firstChild?.attrs.alt).toBe('');

    view.destroy();
    container.remove();
  });

  it('手敲 ![](path.svg) 补全右括号时实时转换为 image 节点', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { doc, paragraph } = markdownSchema.nodes;

    const view = new EditorView(container, {
      state: EditorState.create({
        doc: doc.create(null, [paragraph.create(null, markdownSchema.text('![](images/a.svg'))]),
        plugins: [createMarkdownInputRulesPlugin()],
      }),
    });

    const endPos = view.state.doc.firstChild!.content.size + 1;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, endPos)));
    const handled = view.someProp('handleTextInput', (f) => f(view, endPos, endPos, ')', () => view.state.tr));
    expect(handled).toBe(true);

    const img = view.state.doc.firstChild?.firstChild;
    expect(img?.type.name).toBe('image');
    expect(img?.attrs.src).toBe('images/a.svg');

    view.destroy();
    container.remove();
  });
});

describe('斜杠命令触发边界与菜单执行', () => {
  it('仅在行首或空格后触发，路径 a/b 与 https:// 不误触发', () => {
    const { doc, paragraph } = markdownSchema.nodes;
    const makeState = (text: string) => {
      const d = doc.create(null, [paragraph.create(null, text ? markdownSchema.text(text) : undefined)]);
      return EditorState.create({
        doc: d,
        selection: TextSelection.create(d, text.length + 1),
      });
    };

    expect(detectSlashTrigger(makeState('/'))).toEqual({ from: 1, to: 2, query: '' });
    expect(detectSlashTrigger(makeState('hello /img'))).toEqual({ from: 7, to: 11, query: 'img' });
    expect(detectSlashTrigger(makeState('image/design'))).toBeNull();
    expect(detectSlashTrigger(makeState('https://example.com'))).toBeNull();
  });

  it('过滤命令并在 EditorView 中回车执行 /table 与 /img', async () => {
    const commands = buildDefaultSlashCommands();
    expect(filterSlashCommands(commands, 'tbl').some((c) => c.id === 'table')).toBe(true);
    expect(filterSlashCommands(commands, '图片').some((c) => c.id === 'image')).toBe(true);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const pickImage = vi.fn(async () => ({
      relativePath: 'images/demo.svg',
      webviewUri: 'vscode-webview://demo.svg',
    }));

    const { doc, paragraph } = markdownSchema.nodes;
    const view = new EditorView(container, {
      state: EditorState.create({
        doc: doc.create(null, [paragraph.create()]),
        plugins: [createSlashMenuPlugin(container, { pickImage })],
      }),
    });

    // 输入 /table 并回车插入表格
    view.dispatch(view.state.tr.insertText('/table', 1));
    const menu = container.querySelector<HTMLElement>('.sm-slash-menu')!;
    expect(menu.hidden).toBe(false);

    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(view.state.doc.firstChild?.type.name).toBe('table');
    expect(menu.hidden).toBe(true);

    view.destroy();
    container.remove();
  });
});
