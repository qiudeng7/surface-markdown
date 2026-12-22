import type { MarkType } from 'prosemirror-model';
import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { markdownSchema } from '../core/schema';

const LITERAL_PAIR_MAP: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
};

function isInCodeContext(view: EditorView): boolean {
  const { $from, $to } = view.state.selection;
  return Boolean($from.parent.type.spec.code || $to.parent.type.spec.code);
}

function selectionHasMark(view: EditorView, markType: MarkType): boolean {
  const { state } = view;
  const { from, to } = state.selection;
  return state.doc.rangeHasMark(from, to, markType);
}

function applyFormatOnSelection(
  view: EditorView,
  key: string,
  lastStrikeAt: { time: number; from: number; to: number },
): boolean {
  const { state } = view;
  const { from, to, empty } = state.selection;
  if (empty || isInCodeContext(view)) {
    return false;
  }

  const { strong, em, code, strike } = markdownSchema.marks;

  if (key === '`' && code) {
    const tr = selectionHasMark(view, code)
      ? state.tr.removeMark(from, to, code)
      : state.tr.addMark(from, to, code.create());
    view.dispatch(tr.scrollIntoView());
    return true;
  }

  if ((key === '*' || key === '_') && em && strong) {
    const hasStrong = selectionHasMark(view, strong);
    const hasEm = selectionHasMark(view, em);
    let tr = state.tr;
    if (hasStrong) {
      tr = tr.removeMark(from, to, strong);
    } else if (hasEm) {
      // Second '*' / '_' immediately upgrades italic selection to bold
      tr = tr.removeMark(from, to, em).addMark(from, to, strong.create());
    } else {
      tr = tr.addMark(from, to, em.create());
    }
    view.dispatch(tr.scrollIntoView());
    return true;
  }

  if (key === '~' && strike) {
    const now = Date.now();
    const isRapidSecondTilde =
      now - lastStrikeAt.time <= 450 && lastStrikeAt.from === from && lastStrikeAt.to === to;

    if (selectionHasMark(view, strike)) {
      // Pressing '~~' quickly on selected text keeps strikethrough instead of immediately undoing it
      if (isRapidSecondTilde) {
        lastStrikeAt.time = 0;
        return true;
      }
      view.dispatch(state.tr.removeMark(from, to, strike).scrollIntoView());
      return true;
    }

    lastStrikeAt.time = now;
    lastStrikeAt.from = from;
    lastStrikeAt.to = to;
    view.dispatch(state.tr.addMark(from, to, strike.create()).scrollIntoView());
    return true;
  }

  const close = LITERAL_PAIR_MAP[key];
  if (!close) {
    return false;
  }

  const tr = state.tr.insertText(close, to).insertText(key, from);
  tr.setSelection(TextSelection.create(tr.doc, from + key.length, to + key.length));
  view.dispatch(tr.scrollIntoView());
  return true;
}

export function createAutoPairPlugin(): Plugin {
  const lastStrikeAt = { time: 0, from: -1, to: -1 };

  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (view.composing || event.ctrlKey || event.metaKey || event.altKey) {
          return false;
        }

        if (applyFormatOnSelection(view, event.key, lastStrikeAt)) {
          event.preventDefault();
          return true;
        }
        return false;
      },
      handleTextInput(view, _from, _to, text) {
        if (view.composing || text.length !== 1) {
          return false;
        }

        return applyFormatOnSelection(view, text, lastStrikeAt);
      },
    },
  });
}
