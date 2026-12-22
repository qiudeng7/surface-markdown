import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { createAutoPairPlugin } from '../src/web/behavior/autoPair';
import {
  deleteCurrentBlock,
  deleteEmptyParagraphAfterContainer,
  duplicateBlockDown,
  insertParagraphAbove,
  insertParagraphBelow,
  moveBlockDown,
  moveBlockUp,
  selectCurrentBlock,
} from '../src/web/behavior/keymap';
import { parseMarkdownToDoc } from '../src/web/core/codec';
import { markdownSchema } from '../src/web/core/schema';

function createStateWithCursorInBlock(markdown: string, blockIndex: number): EditorState {
  const doc = parseMarkdownToDoc(markdown);
  let pos = 0;
  for (let i = 0; i < blockIndex; i++) {
    pos += doc.child(i).nodeSize;
  }
  const cursorPos = pos + 1;
  return EditorState.create({
    doc,
    selection: TextSelection.create(doc, cursorPos),
  });
}

function runCommand(
  state: EditorState,
  command: (s: EditorState, d?: (tr: EditorState['tr']) => void) => boolean,
): { applied: boolean; state: EditorState } {
  let nextState = state;
  const applied = command(state, (tr) => {
    nextState = state.apply(tr);
  });
  return { applied, state: nextState };
}

function blockTexts(state: EditorState): string[] {
  const texts: string[] = [];
  state.doc.forEach((child) => {
    texts.push(child.textContent);
  });
  return texts;
}

describe('keymap 块级命令', () => {
  it('moveBlockUp / moveBlockDown 上下移动当前块', () => {
    const initial = createStateWithCursorInBlock('第一段\n\n第二段\n\n第三段', 1);

    const movedUp = runCommand(initial, moveBlockUp);
    expect(movedUp.applied).toBe(true);
    expect(blockTexts(movedUp.state)).toEqual(['第二段', '第一段', '第三段']);

    // 已在顶部时不可继续上移
    const movedUpAgain = runCommand(movedUp.state, moveBlockUp);
    expect(movedUpAgain.applied).toBe(false);

    const movedDown = runCommand(movedUp.state, moveBlockDown);
    expect(movedDown.applied).toBe(true);
    expect(blockTexts(movedDown.state)).toEqual(['第一段', '第二段', '第三段']);
  });

  it('moveBlockUp 不会把正文块移到 frontmatter 之前', () => {
    const initial = createStateWithCursorInBlock('---\ntitle: demo\n---\n\n第一段', 1);
    const result = runCommand(initial, moveBlockUp);
    expect(result.applied).toBe(false);
    expect(result.state.doc.firstChild?.type).toBe(markdownSchema.nodes.frontmatter);
  });

  it('duplicateBlockDown 向下复制当前块', () => {
    const initial = createStateWithCursorInBlock('第一段\n\n第二段', 0);
    const result = runCommand(initial, duplicateBlockDown);

    expect(result.applied).toBe(true);
    expect(blockTexts(result.state)).toEqual(['第一段', '第一段', '第二段']);
  });

  it('deleteCurrentBlock 删除当前块并在仅剩一块时兜底空段落', () => {
    const twoBlocks = createStateWithCursorInBlock('第一段\n\n第二段', 0);
    const afterFirstDelete = runCommand(twoBlocks, deleteCurrentBlock);
    expect(afterFirstDelete.applied).toBe(true);
    expect(blockTexts(afterFirstDelete.state)).toEqual(['第二段']);

    const afterLastDelete = runCommand(afterFirstDelete.state, deleteCurrentBlock);
    expect(afterLastDelete.applied).toBe(true);
    expect(afterLastDelete.state.doc.childCount).toBe(1);
    expect(afterLastDelete.state.doc.firstChild?.type).toBe(markdownSchema.nodes.paragraph);
    expect(afterLastDelete.state.doc.firstChild?.textContent).toBe('');
  });

  it('insertParagraphBelow 与 insertParagraphAbove 在块上下插入新段落并移入光标', () => {
    const initial = createStateWithCursorInBlock('中间段落', 0);

    const below = runCommand(initial, insertParagraphBelow);
    expect(below.applied).toBe(true);
    expect(blockTexts(below.state)).toEqual(['中间段落', '']);
    expect(below.state.selection.$from.index(0)).toBe(1);

    const above = runCommand(initial, insertParagraphAbove);
    expect(above.applied).toBe(true);
    expect(blockTexts(above.state)).toEqual(['', '中间段落']);
    expect(above.state.selection.$from.index(0)).toBe(0);
  });

  it('selectCurrentBlock 选中当前整个块的文本', () => {
    const initial = createStateWithCursorInBlock('第一段内容\n\n第二段内容', 1);
    const selected = runCommand(initial, selectCurrentBlock);

    expect(selected.applied).toBe(true);
    const { from, to } = selected.state.selection;
    expect(selected.state.doc.textBetween(from, to)).toBe('第二段内容');
  });
});

describe('autoPair 选区自动包裹', () => {
  it('非空选区输入配对符号时自动包裹并保持选中原文本', () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);

    const doc = parseMarkdownToDoc('hello world');
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, 6), // "hello"
      plugins: [createAutoPairPlugin()],
    });
    const view = new EditorView(mount, { state });

    try {
      const event = new KeyboardEvent('keydown', { key: '(', cancelable: true });
      const handled = view.someProp('handleKeyDown', (fn) => fn(view, event));

      expect(handled).toBe(true);
      expect(view.state.doc.textContent).toBe('(hello) world');
      const { from, to } = view.state.selection;
      expect(view.state.doc.textBetween(from, to)).toBe('hello');
    } finally {
      view.destroy();
      mount.remove();
    }
  });

  it('非空选区输入 `、*、**、~~ 直接施加行内样式而不插入字面符号', () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);

    const doc = parseMarkdownToDoc('hello world');
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, 6), // "hello"
      plugins: [createAutoPairPlugin()],
    });
    const view = new EditorView(mount, { state });

    try {
      // 第一次 * -> 斜体
      view.someProp('handleKeyDown', (fn) =>
        fn(view, new KeyboardEvent('keydown', { key: '*', cancelable: true })),
      );
      expect(view.state.doc.textContent).toBe('hello world');
      expect(view.state.doc.rangeHasMark(1, 6, markdownSchema.marks.em)).toBe(true);

      // 第二次 * (**) -> 升级为加粗
      view.someProp('handleKeyDown', (fn) =>
        fn(view, new KeyboardEvent('keydown', { key: '*', cancelable: true })),
      );
      expect(view.state.doc.textContent).toBe('hello world');
      expect(view.state.doc.rangeHasMark(1, 6, markdownSchema.marks.strong)).toBe(true);
      expect(view.state.doc.rangeHasMark(1, 6, markdownSchema.marks.em)).toBe(false);

      // 输入 ` -> 直接变成行内代码
      view.someProp('handleKeyDown', (fn) =>
        fn(view, new KeyboardEvent('keydown', { key: '`', cancelable: true })),
      );
      expect(view.state.doc.textContent).toBe('hello world');
      expect(view.state.doc.rangeHasMark(1, 6, markdownSchema.marks.code)).toBe(true);

      // 在普通文本 "world" 上快速连续输入 ~~ -> 保持删除线
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 7, 12)));
      view.someProp('handleKeyDown', (fn) =>
        fn(view, new KeyboardEvent('keydown', { key: '~', cancelable: true })),
      );
      view.someProp('handleKeyDown', (fn) =>
        fn(view, new KeyboardEvent('keydown', { key: '~', cancelable: true })),
      );
      expect(view.state.doc.textContent).toBe('hello world');
      expect(view.state.doc.rangeHasMark(7, 12, markdownSchema.marks.strike)).toBe(true);
    } finally {
      view.destroy();
      mount.remove();
    }
  });

  it('在代码块内或 IME 合成态下不触发自动包裹', () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);

    const doc = parseMarkdownToDoc('```ts\nconst a = 1;\n```');
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 1, 6), // "const"
      plugins: [createAutoPairPlugin()],
    });
    const view = new EditorView(mount, { state });

    try {
      const event = new KeyboardEvent('keydown', { key: '*', cancelable: true });
      const handled = view.someProp('handleKeyDown', (fn) => fn(view, event));

      expect(handled).toBeFalsy();
      expect(view.state.doc.textContent).toBe('const a = 1;');
    } finally {
      view.destroy();
      mount.remove();
    }
  });
});

describe('deleteEmptyParagraphAfterContainer 空行退格进入上方容器块末尾', () => {
  it('在引用块下方空段按 Backspace 删除空段并进入引用末尾，而非把空段变成新引用行', () => {
    const { doc, blockquote, paragraph } = markdownSchema.nodes;
    const d = doc.create(null, [
      blockquote.create(null, [paragraph.create(null, markdownSchema.text('quoted'))]),
      paragraph.create(),
    ]);
    const emptyParaPos = d.firstChild!.nodeSize + 1;
    let state = EditorState.create({
      doc: d,
      selection: TextSelection.create(d, emptyParaPos),
    });

    const applied = deleteEmptyParagraphAfterContainer(state, (tr) => {
      state = state.apply(tr);
    });

    expect(applied).toBe(true);
    expect(state.doc.childCount).toBe(1);
    expect(state.doc.firstChild?.type.name).toBe('blockquote');
    expect(state.doc.firstChild?.childCount).toBe(1);
    expect(state.selection.$from.parent.textContent).toBe('quoted');
    expect(state.selection.$from.parentOffset).toBe('quoted'.length);
  });

  it('在无序列表下方空段按 Backspace 删除空段并进入最后一个列表项末尾', () => {
    const { doc, bullet_list, list_item, paragraph } = markdownSchema.nodes;
    const d = doc.create(null, [
      bullet_list.create({ bullet: '-' }, [
        list_item.create(null, [paragraph.create(null, markdownSchema.text('item 1'))]),
      ]),
      paragraph.create(),
    ]);
    const emptyParaPos = d.firstChild!.nodeSize + 1;
    let state = EditorState.create({
      doc: d,
      selection: TextSelection.create(d, emptyParaPos),
    });

    const applied = deleteEmptyParagraphAfterContainer(state, (tr) => {
      state = state.apply(tr);
    });

    expect(applied).toBe(true);
    expect(state.doc.childCount).toBe(1);
    expect(state.doc.firstChild?.type.name).toBe('bullet_list');
    expect(state.doc.firstChild?.childCount).toBe(1);
    expect(state.selection.$from.parent.textContent).toBe('item 1');
    expect(state.selection.$from.parentOffset).toBe('item 1'.length);
  });
});
