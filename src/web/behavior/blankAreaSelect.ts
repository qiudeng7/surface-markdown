import { Selection, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

export function attachBlankAreaSelect(
  root: HTMLElement,
  editorHost: HTMLElement,
  getView: () => EditorView | null,
): () => void {
  let cleanupDrag: (() => void) | null = null;

  const handleMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0) {
      return;
    }
    const view = getView();
    if (!view) {
      return;
    }

    const isBlankTarget =
      event.target === root || event.target === editorHost || event.target === view.dom;
    if (!isBlankTarget) {
      return;
    }

    const pmRect = view.dom.getBoundingClientRect();
    const lastEl = view.dom.lastElementChild as HTMLElement | null;
    const contentBottom = lastEl ? lastEl.getBoundingClientRect().bottom : pmRect.top;

    // Only hijack when pressing in the blank area below the last block
    if (event.clientY <= contentBottom) {
      return;
    }

    event.preventDefault();
    cleanupDrag?.();

    const endSelection = Selection.atEnd(view.state.doc);
    const anchorPos = endSelection.from;
    view.dispatch(view.state.tr.setSelection(endSelection));
    view.focus();

    const startX = event.clientX;
    const startY = event.clientY;
    let didDrag = false;

    const handleMouseMove = (moveEvent: MouseEvent): void => {
      if ((moveEvent.buttons & 1) === 0) {
        finishDrag();
        return;
      }

      if (!didDrag) {
        const dist = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
        if (dist < 3) {
          return;
        }
        didDrag = true;
      }

      const currentView = getView();
      if (!currentView) {
        finishDrag();
        return;
      }

      const rect = currentView.dom.getBoundingClientRect();
      const clampedX = Math.min(Math.max(moveEvent.clientX, rect.left + 2), rect.right - 2);

      let headPos = anchorPos;
      if (moveEvent.clientY <= contentBottom) {
        const coords = currentView.posAtCoords({
          left: clampedX,
          top: Math.max(moveEvent.clientY, rect.top + 2),
        });
        if (coords) {
          headPos = coords.pos;
        }
      }

      const { doc } = currentView.state;
      const safeAnchor = Math.min(Math.max(anchorPos, 0), doc.content.size);
      const safeHead = Math.min(Math.max(headPos, 0), doc.content.size);

      try {
        const nextSel = TextSelection.between(doc.resolve(safeAnchor), doc.resolve(safeHead));
        if (!nextSel.eq(currentView.state.selection)) {
          currentView.dispatch(currentView.state.tr.setSelection(nextSel));
        }
      } catch {
        // Ignore transient invalid selection positions during drag
      }
    };

    const finishDrag = (): void => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', finishDrag);
      cleanupDrag = null;

      if (!didDrag) {
        const currentView = getView();
        if (!currentView) {
          return;
        }
        const { state } = currentView;
        const lastChild = state.doc.lastChild;
        const paraType = state.schema.nodes.paragraph;
        if (lastChild && paraType && lastChild.type !== paraType) {
          const endPos = state.doc.content.size;
          let tr = state.tr.insert(endPos, paraType.create());
          tr = tr.setSelection(TextSelection.create(tr.doc, endPos + 1)).scrollIntoView();
          currentView.dispatch(tr);
          currentView.focus();
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', finishDrag);
    cleanupDrag = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', finishDrag);
      cleanupDrag = null;
    };
  };

  root.addEventListener('mousedown', handleMouseDown);

  return () => {
    cleanupDrag?.();
    root.removeEventListener('mousedown', handleMouseDown);
  };
}
