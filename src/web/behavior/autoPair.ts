import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

const AUTO_PAIR_MAP: Record<string, string> = {
  '*': '*',
  _: '_',
  '`': '`',
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
  '~': '~',
};

function isInCodeContext(view: EditorView): boolean {
  const { $from, $to } = view.state.selection;
  return Boolean($from.parent.type.spec.code || $to.parent.type.spec.code);
}

function wrapSelectionWithPair(view: EditorView, open: string, close: string): boolean {
  const { state } = view;
  const { from, to, empty } = state.selection;
  if (empty || isInCodeContext(view)) {
    return false;
  }

  const tr = state.tr.insertText(close, to).insertText(open, from);
  tr.setSelection(TextSelection.create(tr.doc, from + open.length, to + open.length));
  view.dispatch(tr.scrollIntoView());
  return true;
}

export function createAutoPairPlugin(): Plugin {
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (view.composing || event.ctrlKey || event.metaKey || event.altKey) {
          return false;
        }

        const close = AUTO_PAIR_MAP[event.key];
        if (!close) {
          return false;
        }

        if (wrapSelectionWithPair(view, event.key, close)) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      handleTextInput(view, _from, _to, text) {
        if (view.composing || text.length !== 1) {
          return false;
        }

        const close = AUTO_PAIR_MAP[text];
        if (!close) {
          return false;
        }

        return wrapSelectionWithPair(view, text, close);
      },
    },
  });
}
