import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { describe, expect, it, vi } from 'vitest';
import { createClipboardPlugin, extractSingleUrl } from '../src/web/behavior/clipboard';
import { openLangPicker } from '../src/web/blocks/langPicker';
import { createLinkHoverCardPlugin } from '../src/web/blocks/linkHoverCard';
import { markdownSchema } from '../src/web/core/schema';

describe('extractSingleUrl 与选区粘贴 URL 自动转链接', () => {
  it('准确区分单个安全 URL 与普通文本或危险协议', () => {
    expect(extractSingleUrl('https://github.com/qiudeng7/surface-markdown')).toBe(
      'https://github.com/qiudeng7/surface-markdown',
    );
    expect(extractSingleUrl('  http://example.com/a?b=1  ')).toBe('http://example.com/a?b=1');
    expect(extractSingleUrl('hello world')).toBeNull();
    expect(extractSingleUrl('https://a.com https://b.com')).toBeNull();
    expect(extractSingleUrl('javascript:alert(1)')).toBeNull();
  });

  it('选中文本粘贴 URL 时施加 link mark 而不替换原文', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const { doc, paragraph } = markdownSchema.nodes;
    const view = new EditorView(container, {
      state: EditorState.create({
        doc: doc.create(null, [paragraph.create(null, markdownSchema.text('Visit GitHub now'))]),
        plugins: [createClipboardPlugin()],
      }),
    });

    // 选中 "GitHub" (pos 7..13)
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 7, 13)));

    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        items: [],
        files: [],
        getData: (type: string) => (type === 'text/plain' ? 'https://github.com' : ''),
      },
    });
    view.dom.dispatchEvent(pasteEvent);

    expect(view.state.doc.textContent).toBe('Visit GitHub now');
    const linkMark = view.state.doc.nodeAt(8)?.marks.find((m) => m.type.name === 'link');
    expect(linkMark?.attrs.href).toBe('https://github.com');

    view.destroy();
    container.remove();
  });
});

describe('openLangPicker 滚动与选择行为', () => {
  it('内部列表滚动不关闭弹窗，外层窗口滚动时关闭弹窗', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const onSelect = vi.fn();

    const picker = openLangPicker({
      anchor,
      currentLanguage: 'shell',
      onSelect,
    });

    const popover = document.querySelector('.sm-code-lang-popover') as HTMLElement;
    const listEl = popover.querySelector('.sm-code-lang-list') as HTMLElement;
    expect(popover).not.toBeNull();

    // 弹窗内部列表滚动不应关闭
    listEl.dispatchEvent(new Event('scroll', { bubbles: false }));
    expect(document.querySelector('.sm-code-lang-popover')).not.toBeNull();

    // 外部 window 滚动时关闭
    window.dispatchEvent(new Event('scroll'));
    expect(document.querySelector('.sm-code-lang-popover')).toBeNull();

    picker.close();
    anchor.remove();
  });
});

describe('createLinkHoverCardPlugin 仅 hover 展示与编辑', () => {
  it('hover 链接时展示胶囊，支持编辑 href 与移除链接', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const onOpenLink = vi.fn();

    const { doc, paragraph } = markdownSchema.nodes;
    const linkMark = markdownSchema.marks.link.create({ href: 'https://example.com' });
    const view = new EditorView(container, {
      state: EditorState.create({
        doc: doc.create(null, [
          paragraph.create(null, [
            markdownSchema.text('See '),
            markdownSchema.text('Docs', [linkMark]),
          ]),
        ]),
        plugins: [createLinkHoverCardPlugin(container, { onOpenLink })],
      }),
    });

    const card = container.querySelector<HTMLElement>('.sm-link-hover-card')!;
    expect(card.hidden).toBe(true);

    const anchor = view.dom.querySelector('a[href]') as HTMLAnchorElement;
    anchor.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(card.hidden).toBe(false);

    // 点击 Open
    const openBtn = card.querySelector<HTMLButtonElement>('[data-action="open"]')!;
    openBtn.click();
    expect(onOpenLink).toHaveBeenCalledWith('https://example.com');

    // 点击 Edit 并保存新地址
    const editBtn = card.querySelector<HTMLButtonElement>('[data-action="edit"]')!;
    editBtn.click();
    const input = card.querySelector<HTMLInputElement>('[data-field="href"]')!;
    input.value = 'https://example.com/v2';
    const saveBtn = card.querySelector<HTMLButtonElement>('[data-action="save"]')!;
    saveBtn.click();

    const updated = view.state.doc.nodeAt(6)?.marks.find((m) => m.type.name === 'link');
    expect(updated?.attrs.href).toBe('https://example.com/v2');

    view.destroy();
    container.remove();
  });
});
