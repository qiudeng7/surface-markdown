import {
  chainCommands,
  deleteSelection,
  joinBackward,
  lift,
  selectNodeBackward,
  setBlockType,
  splitBlock,
  toggleMark,
} from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import type { MarkType, Node as ProseMirrorNode } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list';
import {
  type Command,
  type EditorState,
  NodeSelection,
  Plugin,
  Selection,
  TextSelection,
} from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { serializeDocToMarkdown } from '../core/codec';
import { markdownSchema } from '../core/schema';

interface BlockLocation {
  parent: ProseMirrorNode;
  parentDepth: number;
  index: number;
  pos: number;
  end: number;
  node: ProseMirrorNode;
  isListItem: boolean;
}

function resolveCurrentBlock(state: EditorState): BlockLocation | null {
  const { $from } = state.selection;
  if ($from.depth === 0) {
    return null;
  }

  // Prefer the innermost list_item when cursor is inside a list
  for (let d = $from.depth; d >= 1; d--) {
    const node = $from.node(d);
    if (node.type === markdownSchema.nodes.list_item && d >= 2) {
      const parentDepth = d - 1;
      const parent = $from.node(parentDepth);
      return {
        parent,
        parentDepth,
        index: $from.index(parentDepth),
        pos: $from.before(d),
        end: $from.after(d),
        node,
        isListItem: true,
      };
    }
  }

  // Otherwise operate on the top-level block under doc
  const node = $from.node(1);
  return {
    parent: state.doc,
    parentDepth: 0,
    index: $from.index(0),
    pos: $from.before(1),
    end: $from.after(1),
    node,
    isListItem: false,
  };
}

function isFrontmatter(node: ProseMirrorNode | null | undefined): boolean {
  return Boolean(node && node.type === markdownSchema.nodes.frontmatter);
}

function createEmptyBlockFor(loc: BlockLocation): ProseMirrorNode {
  const paragraph = markdownSchema.nodes.paragraph.create();
  if (loc.isListItem) {
    return markdownSchema.nodes.list_item.create({ checked: null }, [paragraph]);
  }
  return paragraph;
}

export const moveBlockUp: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc || loc.index === 0 || isFrontmatter(loc.node)) {
    return false;
  }

  if (
    loc.parent === state.doc &&
    loc.index === 1 &&
    isFrontmatter(loc.parent.child(0))
  ) {
    return false;
  }

  const prevNode = loc.parent.child(loc.index - 1);
  const prevPos = loc.pos - prevNode.nodeSize;
  const relOffset = Math.max(1, state.selection.from - loc.pos);

  if (dispatch) {
    const tr = state.tr.delete(loc.pos, loc.end).insert(prevPos, loc.node);
    const targetPos = Math.min(prevPos + relOffset, tr.doc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(targetPos)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const moveBlockDown: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc || loc.index >= loc.parent.childCount - 1 || isFrontmatter(loc.node)) {
    return false;
  }

  const nextNode = loc.parent.child(loc.index + 1);
  const relOffset = Math.max(1, state.selection.from - loc.pos);

  if (dispatch) {
    const insertPos = loc.pos + nextNode.nodeSize;
    const tr = state.tr.delete(loc.pos, loc.end).insert(insertPos, loc.node);
    const targetPos = Math.min(insertPos + relOffset, tr.doc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(targetPos)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const duplicateBlockUp: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc || isFrontmatter(loc.node)) {
    return false;
  }

  const relOffset = Math.max(1, state.selection.from - loc.pos);
  if (dispatch) {
    const copy = loc.node.copy(loc.node.content);
    const tr = state.tr.insert(loc.pos, copy);
    const targetPos = Math.min(loc.pos + relOffset, tr.doc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(targetPos)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const duplicateBlockDown: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc || isFrontmatter(loc.node)) {
    return false;
  }

  const relOffset = Math.max(1, state.selection.from - loc.pos);
  if (dispatch) {
    const copy = loc.node.copy(loc.node.content);
    const tr = state.tr.insert(loc.end, copy);
    const targetPos = Math.min(loc.end + relOffset, tr.doc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(targetPos)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const deleteCurrentBlock: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc || isFrontmatter(loc.node)) {
    return false;
  }

  if (dispatch) {
    const tr = state.tr;

    if (loc.isListItem && loc.parent.childCount === 1) {
      // Removing the only item in a list: remove the whole list container
      const listPos = state.selection.$from.before(loc.parentDepth);
      const listEnd = state.selection.$from.after(loc.parentDepth);
      const grandParent = state.selection.$from.node(loc.parentDepth - 1);
      const remainingBlocks =
        grandParent === state.doc
          ? grandParent.childCount - (isFrontmatter(grandParent.firstChild) ? 1 : 0)
          : grandParent.childCount;

      if (remainingBlocks <= 1) {
        tr.replaceWith(listPos, listEnd, markdownSchema.nodes.paragraph.create());
        tr.setSelection(Selection.near(tr.doc.resolve(Math.min(listPos + 1, tr.doc.content.size))));
      } else {
        tr.delete(listPos, listEnd);
        tr.setSelection(Selection.near(tr.doc.resolve(Math.min(listPos, tr.doc.content.size))));
      }
      dispatch(tr.scrollIntoView());
      return true;
    }

    const nonFrontmatterCount =
      loc.parent === state.doc
        ? loc.parent.childCount - (isFrontmatter(loc.parent.firstChild) ? 1 : 0)
        : loc.parent.childCount;

    if (nonFrontmatterCount <= 1) {
      const replacement = createEmptyBlockFor(loc);
      tr.replaceWith(loc.pos, loc.end, replacement);
      const cursorPos = Math.min(loc.pos + (loc.isListItem ? 2 : 1), tr.doc.content.size);
      tr.setSelection(Selection.near(tr.doc.resolve(cursorPos)));
    } else {
      tr.delete(loc.pos, loc.end);
      const clamped = Math.min(loc.pos, tr.doc.content.size);
      tr.setSelection(Selection.near(tr.doc.resolve(clamped)));
    }

    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const insertParagraphBelow: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc) {
    return false;
  }

  if (dispatch) {
    const newBlock = createEmptyBlockFor(loc);
    const tr = state.tr.insert(loc.end, newBlock);
    const cursorPos = Math.min(loc.end + (loc.isListItem ? 2 : 1), tr.doc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(cursorPos)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const insertParagraphAbove: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc || isFrontmatter(loc.node)) {
    return false;
  }

  if (dispatch) {
    const newBlock = createEmptyBlockFor(loc);
    const tr = state.tr.insert(loc.pos, newBlock);
    const cursorPos = Math.min(loc.pos + (loc.isListItem ? 2 : 1), tr.doc.content.size);
    tr.setSelection(Selection.near(tr.doc.resolve(cursorPos)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const selectCurrentBlock: Command = (state, dispatch) => {
  const loc = resolveCurrentBlock(state);
  if (!loc) {
    return false;
  }

  if (dispatch) {
    const tr = state.tr;
    if (loc.node.isAtom || loc.node.content.size === 0) {
      if (NodeSelection.isSelectable(loc.node)) {
        tr.setSelection(NodeSelection.create(state.doc, loc.pos));
      } else {
        tr.setSelection(Selection.near(state.doc.resolve(loc.pos + 1)));
      }
    } else {
      const startSel = Selection.near(state.doc.resolve(loc.pos + 1), 1);
      const endSel = Selection.near(state.doc.resolve(loc.end - 1), -1);
      if (startSel instanceof TextSelection && endSel instanceof TextSelection) {
        tr.setSelection(TextSelection.create(state.doc, startSel.from, endSel.to));
      } else {
        tr.setSelection(NodeSelection.create(state.doc, loc.pos));
      }
    }
    dispatch(tr);
  }
  return true;
};

const insertHardBreak: Command = (state, dispatch) => {
  const { hard_break } = markdownSchema.nodes;
  if (!hard_break) return false;
  if (dispatch) {
    dispatch(state.tr.replaceSelectionWith(hard_break.create()).scrollIntoView());
  }
  return true;
};

const degradeEmptyHeadingOrQuote: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0) {
    return false;
  }

  if ($from.parent.type === markdownSchema.nodes.heading) {
    return setBlockType(markdownSchema.nodes.paragraph)(state, dispatch);
  }

  for (let d = $from.depth; d >= 1; d--) {
    if ($from.node(d).type === markdownSchema.nodes.blockquote) {
      return lift(state, dispatch);
    }
  }

  return false;
};

const liftListOnBackspace: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0) {
    return false;
  }
  return liftListItem(markdownSchema.nodes.list_item)(state, dispatch);
};

function createHeadingCommand(level: number): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    if (
      $from.parent.type === markdownSchema.nodes.heading &&
      $from.parent.attrs.level === level
    ) {
      return setBlockType(markdownSchema.nodes.paragraph)(state, dispatch);
    }
    return setBlockType(markdownSchema.nodes.heading, { level })(state, dispatch);
  };
}

function toggleMarkCommand(markType: MarkType): Command {
  return toggleMark(markType);
}

function serializeBlockForClipboard(node: ProseMirrorNode): string {
  const content =
    node.type === markdownSchema.nodes.list_item
      ? [markdownSchema.nodes.bullet_list.create({ bullet: '-' }, [node])]
      : [node];
  const tempDoc = markdownSchema.nodes.doc.create(null, content);
  return serializeDocToMarkdown(tempDoc);
}

function copyOrCutEmptySelection(view: EditorView, cut: boolean): boolean {
  const { state } = view;
  if (!state.selection.empty) {
    return false;
  }

  const loc = resolveCurrentBlock(state);
  if (!loc || isFrontmatter(loc.node)) {
    return false;
  }

  const markdown = serializeBlockForClipboard(loc.node);
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(markdown).catch(() => {
      // Ignore clipboard permission errors in restricted contexts
    });
  }

  if (cut) {
    return deleteCurrentBlock(state, view.dispatch);
  }
  return true;
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

function normalizeKey(key: string): string {
  if (key.length === 1) {
    return key.toLowerCase();
  }
  return key;
}

function eventToBindingKey(event: KeyboardEvent): string {
  const isMac = isMacPlatform();
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const parts: string[] = [];

  if (mod) parts.push('Mod');
  if (event.shiftKey) parts.push('Shift');
  if (event.altKey) parts.push('Alt');
  if (isMac && event.ctrlKey) parts.push('Ctrl');
  if (!isMac && event.metaKey) parts.push('Meta');

  parts.push(normalizeKey(event.key));
  return parts.join('-');
}

const convertFenceOrHrOnEnter: Command = (state, dispatch) => {
  const { selection } = state;
  if (!selection.empty) {
    return false;
  }
  const { $from } = selection;
  if ($from.parent.type !== markdownSchema.nodes.paragraph) {
    return false;
  }
  const text = $from.parent.textContent.trim();
  const fenceMatch = /^(?:```|~~~)([a-zA-Z0-9_+-]*)$/.exec(text);
  if (fenceMatch) {
    const codeBlockType = markdownSchema.nodes.code_block;
    if (!codeBlockType) {
      return false;
    }
    if (dispatch) {
      const from = $from.before();
      const to = $from.after();
      const language = fenceMatch[1] || '';
      const codeNode = codeBlockType.create({ language });
      let tr = state.tr.replaceWith(from, to, codeNode);
      tr = tr.setSelection(NodeSelection.create(tr.doc, from)).scrollIntoView();
      dispatch(tr);
    }
    return true;
  }

  if (/^(?:---|\*\*\*|___)$/.test(text)) {
    const hrType = markdownSchema.nodes.horizontal_rule;
    const paraType = markdownSchema.nodes.paragraph;
    if (!hrType || !paraType) {
      return false;
    }
    if (dispatch) {
      const from = $from.before();
      const to = $from.after();
      let tr = state.tr.replaceWith(from, to, [hrType.create(), paraType.create()]);
      tr = tr.setSelection(TextSelection.create(tr.doc, from + 2)).scrollIntoView();
      dispatch(tr);
    }
    return true;
  }

  return false;
};

const CONTAINER_PREV_BLOCKS = new Set(['blockquote', 'bullet_list', 'ordered_list', 'table']);

export const deleteEmptyParagraphAfterContainer: Command = (state, dispatch) => {
  const { selection } = state;
  if (!selection.empty) {
    return false;
  }
  const { $from } = selection;
  if ($from.parent.type !== markdownSchema.nodes.paragraph || $from.parent.content.size > 0) {
    return false;
  }
  const parentDepth = $from.depth - 1;
  const index = $from.index(parentDepth);
  if (index <= 0) {
    return false;
  }

  const prevNode = $from.node(parentDepth).child(index - 1);
  const blockStart = $from.before($from.depth);
  const blockEnd = $from.after($from.depth);

  if (CONTAINER_PREV_BLOCKS.has(prevNode.type.name)) {
    if (dispatch) {
      let tr = state.tr.delete(blockStart, blockEnd);
      const targetPos = Math.max(0, blockStart - 1);
      tr = tr.setSelection(Selection.near(tr.doc.resolve(targetPos), -1)).scrollIntoView();
      dispatch(tr);
    }
    return true;
  }

  if (prevNode.type === markdownSchema.nodes.code_block) {
    if (dispatch) {
      const prevStart = blockStart - prevNode.nodeSize;
      let tr = state.tr.delete(blockStart, blockEnd);
      tr = tr.setSelection(NodeSelection.create(tr.doc, prevStart)).scrollIntoView();
      dispatch(tr);
    }
    return true;
  }

  return false;
};

export function createVSCodeKeymapPlugin(): Plugin {
  const enterCommand = chainCommands(
    convertFenceOrHrOnEnter,
    splitListItem(markdownSchema.nodes.list_item),
    splitBlock,
  );

  const backspaceCommand = chainCommands(
    deleteSelection,
    liftListOnBackspace,
    degradeEmptyHeadingOrQuote,
    deleteEmptyParagraphAfterContainer,
    joinBackward,
    selectNodeBackward,
  );

  const bindings: Record<string, Command> = {
    // Basic editing
    Enter: enterCommand,
    'Shift-Enter': insertHardBreak,
    Backspace: backspaceCommand,
    'Mod-z': undo,
    'Mod-Shift-z': redo,
    'Mod-y': redo,

    // VSCode block/line muscle memory
    'Alt-ArrowUp': moveBlockUp,
    'Alt-ArrowDown': moveBlockDown,
    'Shift-Alt-ArrowUp': duplicateBlockUp,
    'Shift-Alt-ArrowDown': duplicateBlockDown,
    'Mod-Shift-k': deleteCurrentBlock,
    'Mod-Enter': insertParagraphBelow,
    'Mod-Shift-Enter': insertParagraphAbove,
    'Mod-l': selectCurrentBlock,
    Tab: sinkListItem(markdownSchema.nodes.list_item),
    'Shift-Tab': liftListItem(markdownSchema.nodes.list_item),

    // Inline marks & headings
    'Mod-b': toggleMarkCommand(markdownSchema.marks.strong),
    'Mod-i': toggleMarkCommand(markdownSchema.marks.em),
    'Mod-`': toggleMarkCommand(markdownSchema.marks.code),
    'Mod-Shift-s': toggleMarkCommand(markdownSchema.marks.strike),
    'Mod-0': setBlockType(markdownSchema.nodes.paragraph),
    'Mod-1': createHeadingCommand(1),
    'Mod-2': createHeadingCommand(2),
    'Mod-3': createHeadingCommand(3),
    'Mod-4': createHeadingCommand(4),
    'Mod-5': createHeadingCommand(5),
    'Mod-6': createHeadingCommand(6),
  };

  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (view.composing) {
          return false;
        }

        const key = eventToBindingKey(event);

        if (key === 'Mod-c' && view.state.selection.empty) {
          if (copyOrCutEmptySelection(view, false)) {
            event.preventDefault();
            return true;
          }
          return false;
        }

        if (key === 'Mod-x' && view.state.selection.empty) {
          if (copyOrCutEmptySelection(view, true)) {
            event.preventDefault();
            return true;
          }
          return false;
        }

        const command = bindings[key];
        if (!command) {
          return false;
        }

        if (command(view.state, view.dispatch, view)) {
          event.preventDefault();
          return true;
        }
        return false;
      },
    },
  });
}
