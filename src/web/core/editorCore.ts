import { dropCursor } from 'prosemirror-dropcursor';
import { gapCursor } from 'prosemirror-gapcursor';
import { history } from 'prosemirror-history';
import type { Node as ProseMirrorNode } from 'prosemirror-model';
import { EditorState, Plugin, Selection, TextSelection } from 'prosemirror-state';
import { EditorView, type NodeViewConstructor } from 'prosemirror-view';

export interface EditorCoreOptions {
  mount: HTMLElement;
  initialDoc: ProseMirrorNode;
  plugins?: Plugin[];
  nodeViews?: Record<string, NodeViewConstructor>;
  onDocChange?: (doc: ProseMirrorNode) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export interface EditorCore {
  readonly view: EditorView;
  getDoc(): ProseMirrorNode;
  replaceDocWithoutHistory(doc: ProseMirrorNode): void;
  markSaved(): void;
  isDirty(): boolean;
  destroy(): void;
}

const EXTERNAL_REPLACE_META = 'surface-markdown:external-replace';

function clampSelection(doc: ProseMirrorNode, anchor: number, head: number): Selection {
  const maxPos = doc.content.size;
  const safeAnchor = Math.min(Math.max(anchor, 0), maxPos);
  const safeHead = Math.min(Math.max(head, 0), maxPos);

  if (safeAnchor !== safeHead) {
    try {
      return TextSelection.create(doc, safeAnchor, safeHead);
    } catch {
      // Fall through to nearest valid selection
    }
  }

  return Selection.near(doc.resolve(safeAnchor));
}

export function createEditorCore(options: EditorCoreOptions): EditorCore {
  const {
    mount,
    initialDoc,
    plugins = [],
    nodeViews,
    onDocChange,
    onDirtyChange,
  } = options;

  let savedDoc: ProseMirrorNode = initialDoc;
  let dirty = false;

  const updateDirty = (nextDoc: ProseMirrorNode) => {
    const nextDirty = !nextDoc.eq(savedDoc);
    if (nextDirty !== dirty) {
      dirty = nextDirty;
      onDirtyChange?.(dirty);
    }
  };

  const state = EditorState.create({
    doc: initialDoc,
    plugins: [history(), gapCursor(), dropCursor(), ...plugins],
  });

  const view = new EditorView(mount, {
    state,
    nodeViews,
    dispatchTransaction(tr) {
      const nextState = view.state.apply(tr);
      view.updateState(nextState);

      if (tr.getMeta(EXTERNAL_REPLACE_META)) {
        return;
      }

      if (tr.docChanged) {
        updateDirty(nextState.doc);
        onDocChange?.(nextState.doc);
      }
    },
  });

  return {
    view,
    getDoc() {
      return view.state.doc;
    },
    replaceDocWithoutHistory(doc: ProseMirrorNode) {
      const currentState = view.state;
      const { anchor, head } = currentState.selection;
      const tr = currentState.tr
        .replaceWith(0, currentState.doc.content.size, doc.content)
        .setMeta('addToHistory', false)
        .setMeta(EXTERNAL_REPLACE_META, true);

      tr.setSelection(clampSelection(tr.doc, anchor, head));
      view.dispatch(tr);

      savedDoc = view.state.doc;
      updateDirty(view.state.doc);
    },
    markSaved() {
      savedDoc = view.state.doc;
      updateDirty(view.state.doc);
    },
    isDirty() {
      return dirty;
    },
    destroy() {
      view.destroy();
    },
  };
}
