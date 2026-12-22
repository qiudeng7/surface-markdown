import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createWordSegmentPlugin,
  findNextWordBoundary,
  findPrevWordBoundary,
  findWordRangeAt,
} from '../src/web/behavior/wordSegment';
import { parseMarkdownToDoc } from '../src/web/core/codec';

function createTestView(markdown: string, anchor: number, head = anchor) {
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const doc = parseMarkdownToDoc(markdown);
  const state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, anchor, head),
    plugins: [createWordSegmentPlugin()],
  });
  const view = new EditorView(mount, { state });
  return {
    view,
    cleanup() {
      view.destroy();
      mount.remove();
    },
  };
}

function dispatchKey(view: EditorView, init: KeyboardEventInit): boolean {
  const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
  return Boolean(view.someProp('handleKeyDown', (fn) => fn(view, event)));
}

describe('wordSegment 纯函数分词边界', () => {
  it('纯中文按语义词切分（我们今天写代码）', () => {
    const text = '我们今天写代码';

    // 向右逐词跳转：我们(2) -> 今天(4) -> 写(5) -> 代码(7)
    const forwardStops: number[] = [];
    let offset = 0;
    while (offset < text.length) {
      offset = findNextWordBoundary(text, offset);
      forwardStops.push(offset);
    }
    expect(forwardStops).toEqual([2, 4, 5, 7]);

    // 向左逐词跳转：代码(5) -> 写(4) -> 今天(2) -> 我们(0)
    const backwardStops: number[] = [];
    offset = text.length;
    while (offset > 0) {
      offset = findPrevWordBoundary(text, offset);
      backwardStops.push(offset);
    }
    expect(backwardStops).toEqual([5, 4, 2, 0]);

    // 词内部定位
    expect(findWordRangeAt(text, 0)).toEqual({ start: 0, end: 2 });
    expect(findWordRangeAt(text, 1)).toEqual({ start: 0, end: 2 });
    expect(findWordRangeAt(text, 3)).toEqual({ start: 2, end: 4 });
    expect(findWordRangeAt(text, 6)).toEqual({ start: 5, end: 7 });
    expect(findWordRangeAt(text, 7)).toEqual({ start: 5, end: 7 });
  });

  it('纯英文跳过连续空白并按单词边界移动', () => {
    const text = 'hello   world_2026  foo';

    expect(findNextWordBoundary(text, 0)).toBe(5);
    expect(findNextWordBoundary(text, 5)).toBe(18);
    expect(findNextWordBoundary(text, 6)).toBe(18);
    expect(findNextWordBoundary(text, 18)).toBe(23);
    expect(findNextWordBoundary(text, 23)).toBe(23);

    expect(findPrevWordBoundary(text, 23)).toBe(20);
    expect(findPrevWordBoundary(text, 20)).toBe(8);
    expect(findPrevWordBoundary(text, 8)).toBe(0);
    expect(findPrevWordBoundary(text, 6)).toBe(0);
    expect(findPrevWordBoundary(text, 0)).toBe(0);

    expect(findWordRangeAt(text, 2)).toEqual({ start: 0, end: 5 });
    expect(findWordRangeAt(text, 5)).toEqual({ start: 0, end: 5 });
    expect(findWordRangeAt(text, 10)).toEqual({ start: 8, end: 18 });
  });

  it('中英混排在中文词与英文单词间平滑切分', () => {
    const text = '使用 Surface Markdown 编写 TypeScript代码';

    expect(findWordRangeAt(text, 1)).toEqual({ start: 0, end: 2 }); // 使用
    expect(findWordRangeAt(text, 5)).toEqual({ start: 3, end: 10 }); // Surface
    expect(findWordRangeAt(text, 15)).toEqual({ start: 11, end: 19 }); // Markdown
    expect(findWordRangeAt(text, 21)).toEqual({ start: 20, end: 22 }); // 编写
    expect(findWordRangeAt(text, 26)).toEqual({ start: 23, end: 33 }); // TypeScript
    expect(findWordRangeAt(text, 34)).toEqual({ start: 33, end: 35 }); // 代码

    expect(findNextWordBoundary(text, 23)).toBe(33);
    expect(findNextWordBoundary(text, 33)).toBe(35);
    expect(findPrevWordBoundary(text, 35)).toBe(33);
    expect(findPrevWordBoundary(text, 33)).toBe(23);
  });

  it('标点符号单独成边界并正确处理空白与越界偏移', () => {
    const text = '你好，世界！';
    expect(findNextWordBoundary(text, 0)).toBe(2); // 你好
    expect(findNextWordBoundary(text, 2)).toBe(3); // ，
    expect(findNextWordBoundary(text, 3)).toBe(5); // 世界
    expect(findNextWordBoundary(text, 5)).toBe(6); // ！

    expect(findPrevWordBoundary(text, 6)).toBe(5);
    expect(findPrevWordBoundary(text, 5)).toBe(3);
    expect(findPrevWordBoundary(text, 3)).toBe(2);
    expect(findPrevWordBoundary(text, 2)).toBe(0);

    const enPunct = 'hello, world!';
    expect(findNextWordBoundary(enPunct, 0)).toBe(5);
    expect(findNextWordBoundary(enPunct, 5)).toBe(6);
    expect(findNextWordBoundary(enPunct, 6)).toBe(12);
    expect(findNextWordBoundary(enPunct, 12)).toBe(13);

    // 边界和空字符串安全
    expect(findPrevWordBoundary('', 0)).toBe(0);
    expect(findNextWordBoundary('', 0)).toBe(0);
    expect(findWordRangeAt('', 0)).toEqual({ start: 0, end: 0 });
    expect(findPrevWordBoundary('   ', 3)).toBe(0);
    expect(findNextWordBoundary('   ', 0)).toBe(3);
    expect(findPrevWordBoundary('abc', -5)).toBe(0);
    expect(findNextWordBoundary('abc', 99)).toBe(3);
  });

  it('当运行环境不支持 Intl.Segmenter 时优雅回退到中英文正则分词', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter');
    Object.defineProperty(Intl, 'Segmenter', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      expect(findNextWordBoundary('hello 世界!', 0)).toBe(5);
      expect(findNextWordBoundary('hello 世界!', 5)).toBe(7);
      expect(findPrevWordBoundary('hello 世界!', 9)).toBe(8);
      expect(findWordRangeAt('hello 世界!', 2)).toEqual({ start: 0, end: 5 });
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(Intl, 'Segmenter', originalDescriptor);
      }
    }
  });
});

describe('createWordSegmentPlugin ProseMirror 集成', () => {
  const originalPlatform = Object.getOwnPropertyDescriptor(navigator, 'platform');

  afterEach(() => {
    if (originalPlatform) {
      Object.defineProperty(navigator, 'platform', originalPlatform);
    }
  });

  it('Ctrl+ArrowLeft / Ctrl+ArrowRight 按词移动光标，含 Shift 扩展选区', () => {
    const { view, cleanup } = createTestView('我们今天写代码 hello world', 1);
    try {
      // 光标在开头 (pos 1) -> Ctrl+ArrowRight -> "我们" 末尾 (pos 3)
      expect(dispatchKey(view, { key: 'ArrowRight', ctrlKey: true })).toBe(true);
      expect(view.state.selection.from).toBe(3);
      expect(view.state.selection.empty).toBe(true);

      // Ctrl+Shift+ArrowRight -> 选中 "今天" (3..5)
      expect(dispatchKey(view, { key: 'ArrowRight', ctrlKey: true, shiftKey: true })).toBe(true);
      expect(view.state.doc.textBetween(view.state.selection.from, view.state.selection.to)).toBe('今天');

      // 再 Ctrl+Shift+ArrowRight -> 扩展选中 "今天写" (3..6)
      expect(dispatchKey(view, { key: 'ArrowRight', ctrlKey: true, shiftKey: true })).toBe(true);
      expect(view.state.doc.textBetween(view.state.selection.from, view.state.selection.to)).toBe('今天写');

      // Ctrl+ArrowLeft -> 折叠并向左移动一个词到 pos 5
      expect(dispatchKey(view, { key: 'ArrowLeft', ctrlKey: true })).toBe(true);
      expect(view.state.selection.empty).toBe(true);
      expect(view.state.selection.head).toBe(5);
    } finally {
      cleanup();
    }
  });

  it('Ctrl+Backspace 与 Ctrl+Delete 按词向前/向后删除', () => {
    const { view, cleanup } = createTestView('我们今天写代码', 8); // 末尾
    try {
      // Ctrl+Backspace 删除 "代码"
      expect(dispatchKey(view, { key: 'Backspace', ctrlKey: true })).toBe(true);
      expect(view.state.doc.textContent).toBe('我们今天写');

      // 把光标移回开头 (pos 1)，Ctrl+Delete 删除 "我们"
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
      expect(dispatchKey(view, { key: 'Delete', ctrlKey: true })).toBe(true);
      expect(view.state.doc.textContent).toBe('今天写');
    } finally {
      cleanup();
    }
  });

  it('handleDoubleClick 在文本块内双击精确选中中文词或英文单词', () => {
    const { view, cleanup } = createTestView('我们今天写 TypeScript 代码', 1);
    try {
      // 双击 "今天" 内部（blockStart=1, offset=3 -> pos=4）
      const dblClick1 = new MouseEvent('dblclick', { cancelable: true });
      const handled1 = view.someProp('handleDoubleClick', (fn) => fn(view, 4, dblClick1));
      expect(handled1).toBe(true);
      expect(view.state.doc.textBetween(view.state.selection.from, view.state.selection.to)).toBe('今天');

      // 双击 "TypeScript" 内部（offset=10 -> pos=11）
      const dblClick2 = new MouseEvent('dblclick', { cancelable: true });
      const handled2 = view.someProp('handleDoubleClick', (fn) => fn(view, 11, dblClick2));
      expect(handled2).toBe(true);
      expect(view.state.doc.textBetween(view.state.selection.from, view.state.selection.to)).toBe('TypeScript');
    } finally {
      cleanup();
    }
  });

  it('在 code_block 内和 IME 合成态下自动放行不干扰', () => {
    const { view, cleanup } = createTestView('```ts\nconst hello = 1;\n```', 1);
    try {
      const handledMove = dispatchKey(view, { key: 'ArrowRight', ctrlKey: true });
      expect(handledMove).toBe(false);

      const dblClick = new MouseEvent('dblclick', { cancelable: true });
      const handledDbl = view.someProp('handleDoubleClick', (fn) => fn(view, 3, dblClick));
      expect(handledDbl).toBeFalsy();
    } finally {
      cleanup();
    }

    const composingCase = createTestView('我们今天写代码', 1);
    try {
      Object.defineProperty(composingCase.view, 'composing', {
        get: () => true,
        configurable: true,
      });
      expect(dispatchKey(composingCase.view, { key: 'ArrowRight', ctrlKey: true })).toBe(false);
    } finally {
      composingCase.cleanup();
    }
  });

  it('在 macOS 上使用 Alt 组合键按词移动和删除', () => {
    Object.defineProperty(navigator, 'platform', {
      value: 'MacIntel',
      configurable: true,
    });

    const { view, cleanup } = createTestView('我们今天写代码', 1);
    try {
      // Ctrl+ArrowRight 在 macOS 上不触发
      expect(dispatchKey(view, { key: 'ArrowRight', ctrlKey: true })).toBe(false);
      // Alt+ArrowRight 触发
      expect(dispatchKey(view, { key: 'ArrowRight', altKey: true })).toBe(true);
      expect(view.state.selection.head).toBe(3);

      // Alt+Backspace 删除 "我们"
      expect(dispatchKey(view, { key: 'Backspace', altKey: true })).toBe(true);
      expect(view.state.doc.textContent).toBe('今天写代码');
    } finally {
      cleanup();
    }
  });
});
