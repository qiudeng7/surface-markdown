import type { Mark, Node as PMNode } from 'prosemirror-model';
import { NodeSelection, Plugin, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { t } from '../../shared/i18n';
import { sanitizeHref } from '../core/sanitizer';

export interface InlineBubbleOptions {
  onOpenLink: (href: string) => void;
  enableLinks?: boolean;
}

interface LinkTarget {
  kind: 'link';
  key: string;
  from: number;
  to: number;
  href: string;
  title: string;
}

interface ImageTarget {
  kind: 'image';
  key: string;
  pos: number;
  to: number;
  node: PMNode;
  src: string;
  alt: string;
}

type BubbleTarget = LinkTarget | ImageTarget;

function findLinkRangeInParent(
  state: EditorState,
  targetPos: number,
  targetMark: Mark,
): { from: number; to: number } | null {
  const $pos = state.doc.resolve(targetPos);
  const parent = $pos.parent;
  const parentStart = $pos.start();
  const linkType = state.schema.marks.link;

  let runStart = -1;
  let runEnd = -1;
  let offset = 0;

  for (let i = 0; i < parent.childCount; i += 1) {
    const child = parent.child(i);
    const childFrom = parentStart + offset;
    const childTo = childFrom + child.nodeSize;
    offset += child.nodeSize;

    const mark = child.marks.find((m) => m.type === linkType);
    const matchesTarget = mark ? mark.eq(targetMark) : false;

    if (matchesTarget) {
      if (runStart === -1) {
        runStart = childFrom;
      }
      runEnd = childTo;
    } else if (runStart !== -1) {
      if (targetPos >= runStart && targetPos <= runEnd) {
        return { from: runStart, to: runEnd };
      }
      runStart = -1;
      runEnd = -1;
    }
  }

  if (runStart !== -1 && targetPos >= runStart && targetPos <= runEnd) {
    return { from: runStart, to: runEnd };
  }

  return null;
}

function detectBubbleTarget(state: EditorState): BubbleTarget | null {
  const { selection } = state;

  if (selection instanceof NodeSelection && selection.node.type.name === 'image') {
    const node = selection.node;
    return {
      kind: 'image',
      key: `image:${selection.from}`,
      pos: selection.from,
      to: selection.to,
      node,
      src: String(node.attrs.src || ''),
      alt: String(node.attrs.alt || ''),
    };
  }

  const linkType = state.schema.marks.link;
  if (!linkType) {
    return null;
  }

  const { $from, from, to, empty } = selection;
  let linkMark = $from.marks().find((m) => m.type === linkType) ?? null;
  let probePos = from;

  if (!linkMark && empty) {
    const afterMark = $from.nodeAfter?.marks.find((m) => m.type === linkType) ?? null;
    const beforeMark = $from.nodeBefore?.marks.find((m) => m.type === linkType) ?? null;
    if (afterMark && beforeMark && afterMark.eq(beforeMark)) {
      linkMark = afterMark;
    } else if (afterMark && $from.parentOffset === 0) {
      linkMark = afterMark;
    }
  }

  if (!linkMark && !empty) {
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (linkMark) {
        return false;
      }
      const found = node.marks.find((m) => m.type === linkType);
      if (found) {
        linkMark = found;
        probePos = Math.max(from, pos);
        return false;
      }
      return true;
    });
  }

  if (!linkMark) {
    return null;
  }

  const range = findLinkRangeInParent(state, probePos, linkMark);
  const rangeFrom = range ? range.from : from;
  const rangeTo = range ? range.to : to;

  return {
    kind: 'link',
    key: `link:${rangeFrom}:${rangeTo}`,
    from: rangeFrom,
    to: rangeTo,
    href: String(linkMark.attrs.href || ''),
    title: linkMark.attrs.title ? String(linkMark.attrs.title) : '',
  };
}

function getTargetBottomCoords(
  view: EditorView,
  target: BubbleTarget,
  container: HTMLElement,
): { top: number; left: number } {
  const containerRect = container.getBoundingClientRect();

  if (target.kind === 'image') {
    const dom = view.nodeDOM(target.pos);
    if (dom instanceof HTMLElement) {
      const rect = dom.getBoundingClientRect();
      return {
        top: Math.max(0, rect.bottom - containerRect.top + container.scrollTop + 6),
        left: Math.max(0, rect.left - containerRect.left + container.scrollLeft),
      };
    }
  }

  try {
    const pos = target.kind === 'link' ? target.from : target.pos;
    const coords = view.coordsAtPos(pos);
    return {
      top: Math.max(0, coords.bottom - containerRect.top + container.scrollTop + 6),
      left: Math.max(0, coords.left - containerRect.left + container.scrollLeft),
    };
  } catch {
    return { top: 0, left: 0 };
  }
}

export function createInlineBubblePlugin(
  container: HTMLElement,
  options: InlineBubbleOptions,
): Plugin {
  return new Plugin({
    view(editorView) {
      const bubble = document.createElement('div');
      bubble.className = 'sm-inline-bubble';
      bubble.hidden = true;
      bubble.style.display = 'none';
      bubble.dataset.visible = 'false';

      // Link form elements
      const linkPanel = document.createElement('div');
      linkPanel.className = 'sm-inline-bubble-panel';
      linkPanel.dataset.panel = 'link';

      const hrefInput = document.createElement('input');
      hrefInput.type = 'text';
      hrefInput.className = 'sm-inline-bubble-input';
      hrefInput.placeholder = 'https://...';
      hrefInput.dataset.field = 'href';
      hrefInput.setAttribute('aria-label', 'Link URL');

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'sm-inline-bubble-input';
      titleInput.placeholder = 'Title (optional)';
      titleInput.dataset.field = 'title';
      titleInput.setAttribute('aria-label', 'Link title');

      const linkApplyBtn = document.createElement('button');
      linkApplyBtn.type = 'button';
      linkApplyBtn.className = 'sm-inline-bubble-btn is-primary';
      linkApplyBtn.textContent = '应用';
      linkApplyBtn.dataset.action = 'apply';

      const linkOpenBtn = document.createElement('button');
      linkOpenBtn.type = 'button';
      linkOpenBtn.className = 'sm-inline-bubble-btn';
      linkOpenBtn.textContent = '打开';
      linkOpenBtn.dataset.action = 'open';

      const linkRemoveBtn = document.createElement('button');
      linkRemoveBtn.type = 'button';
      linkRemoveBtn.className = 'sm-inline-bubble-btn is-danger';
      linkRemoveBtn.textContent = '移除链接';
      linkRemoveBtn.dataset.action = 'unlink';

      linkPanel.append(hrefInput, titleInput, linkApplyBtn, linkOpenBtn, linkRemoveBtn);

      // Image form elements
      const imagePanel = document.createElement('div');
      imagePanel.className = 'sm-inline-bubble-panel';
      imagePanel.dataset.panel = 'image';

      const srcInput = document.createElement('input');
      srcInput.type = 'text';
      srcInput.className = 'sm-inline-bubble-input';
      srcInput.placeholder = t('image.srcPlaceholder');
      srcInput.dataset.field = 'src';
      srcInput.setAttribute('aria-label', 'Image source');

      const altInput = document.createElement('input');
      altInput.type = 'text';
      altInput.className = 'sm-inline-bubble-input';
      altInput.placeholder = t('image.altPlaceholder');
      altInput.dataset.field = 'alt';
      altInput.setAttribute('aria-label', 'Image alt text');

      const imageApplyBtn = document.createElement('button');
      imageApplyBtn.type = 'button';
      imageApplyBtn.className = 'sm-inline-bubble-btn is-primary';
      imageApplyBtn.textContent = t('image.apply');
      imageApplyBtn.dataset.action = 'apply';

      const imageDeleteBtn = document.createElement('button');
      imageDeleteBtn.type = 'button';
      imageDeleteBtn.className = 'sm-inline-bubble-btn is-danger';
      imageDeleteBtn.textContent = t('image.delete');
      imageDeleteBtn.dataset.action = 'delete-image';

      imagePanel.append(srcInput, altInput, imageApplyBtn, imageDeleteBtn);

      bubble.append(linkPanel, imagePanel);
      container.appendChild(bubble);

      let activeTarget: BubbleTarget | null = null;
      let lastRenderedKey = '';
      let dismissedKey: string | null = null;

      const clearError = () => {
        hrefInput.classList.remove('is-invalid');
        hrefInput.removeAttribute('data-invalid');
      };

      const hide = () => {
        bubble.hidden = true;
        bubble.style.display = 'none';
        bubble.dataset.visible = 'false';
        bubble.removeAttribute('data-mode');
      };

      const dismiss = () => {
        if (activeTarget) {
          dismissedKey = activeTarget.key;
        }
        hide();
        editorView.focus();
      };

      const applyLinkEdit = () => {
        if (!activeTarget || activeTarget.kind !== 'link') {
          return;
        }

        const safeHref = sanitizeHref(hrefInput.value);
        if (!safeHref) {
          hrefInput.classList.add('is-invalid');
          hrefInput.dataset.invalid = 'true';
          return;
        }

        clearError();
        const linkType = editorView.state.schema.marks.link;
        const nextTitle = titleInput.value.trim();
        const tr = editorView.state.tr
          .removeMark(activeTarget.from, activeTarget.to, linkType)
          .addMark(
            activeTarget.from,
            activeTarget.to,
            linkType.create({
              href: safeHref,
              title: nextTitle || null,
            }),
          );

        editorView.dispatch(tr);
        editorView.focus();
      };

      const openActiveLink = () => {
        if (!activeTarget || activeTarget.kind !== 'link') {
          return;
        }
        const safeHref = sanitizeHref(hrefInput.value || activeTarget.href);
        if (!safeHref) {
          hrefInput.classList.add('is-invalid');
          hrefInput.dataset.invalid = 'true';
          return;
        }
        clearError();
        options.onOpenLink(safeHref);
      };

      const removeActiveLink = () => {
        if (!activeTarget || activeTarget.kind !== 'link') {
          return;
        }
        const linkType = editorView.state.schema.marks.link;
        const tr = editorView.state.tr.removeMark(activeTarget.from, activeTarget.to, linkType);
        editorView.dispatch(tr);
        hide();
        editorView.focus();
      };

      const applyImageEdit = () => {
        if (!activeTarget || activeTarget.kind !== 'image') {
          return;
        }
        const nextSrc = srcInput.value.trim();
        const nextAlt = altInput.value;
        const tr = editorView.state.tr.setNodeMarkup(activeTarget.pos, undefined, {
          ...activeTarget.node.attrs,
          src: nextSrc,
          alt: nextAlt,
        });
        tr.setSelection(NodeSelection.create(tr.doc, activeTarget.pos));
        editorView.dispatch(tr);
        editorView.focus();
      };

      const deleteActiveImage = () => {
        if (!activeTarget || activeTarget.kind !== 'image') {
          return;
        }
        const tr = editorView.state.tr.delete(activeTarget.pos, activeTarget.to);
        editorView.dispatch(tr);
        hide();
        editorView.focus();
      };

      const handleBubbleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
          return;
        }
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          event.stopPropagation();
          if (activeTarget?.kind === 'link') {
            applyLinkEdit();
          } else if (activeTarget?.kind === 'image') {
            applyImageEdit();
          }
        }
      };

      const handleEditorKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && bubble.dataset.visible === 'true') {
          event.preventDefault();
          dismiss();
        }
      };

      for (const button of [linkApplyBtn, linkOpenBtn, linkRemoveBtn, imageApplyBtn, imageDeleteBtn]) {
        button.addEventListener('mousedown', (event) => {
          event.preventDefault();
        });
      }

      hrefInput.addEventListener('input', clearError);
      linkApplyBtn.addEventListener('click', applyLinkEdit);
      linkOpenBtn.addEventListener('click', openActiveLink);
      linkRemoveBtn.addEventListener('click', removeActiveLink);
      imageApplyBtn.addEventListener('click', applyImageEdit);
      imageDeleteBtn.addEventListener('click', deleteActiveImage);
      bubble.addEventListener('keydown', handleBubbleKeyDown);
      editorView.dom.addEventListener('keydown', handleEditorKeyDown);

      const sync = (view: EditorView) => {
        const rawTarget = detectBubbleTarget(view.state);
        const target =
          rawTarget && rawTarget.kind === 'link' && options.enableLinks === false ? null : rawTarget;
        activeTarget = target;

        if (!target) {
          dismissedKey = null;
          lastRenderedKey = '';
          hide();
          return;
        }

        if (dismissedKey === target.key) {
          hide();
          return;
        }

        if (dismissedKey && dismissedKey !== target.key) {
          dismissedKey = null;
        }

        const isEditingInsideBubble = bubble.contains(document.activeElement);
        const targetChanged = lastRenderedKey !== target.key;

        if (target.kind === 'link') {
          linkPanel.style.display = 'inline-flex';
          imagePanel.style.display = 'none';
          bubble.dataset.mode = 'link';

          if (targetChanged || !isEditingInsideBubble) {
            hrefInput.value = target.href;
            titleInput.value = target.title;
            clearError();
          }
        } else {
          linkPanel.style.display = 'none';
          imagePanel.style.display = 'inline-flex';
          bubble.dataset.mode = 'image';

          if (targetChanged || !isEditingInsideBubble) {
            srcInput.value = target.src;
            altInput.value = target.alt;
          }
        }

        lastRenderedKey = target.key;
        bubble.hidden = false;
        bubble.style.display = 'inline-flex';
        bubble.dataset.visible = 'true';

        const { top, left } = getTargetBottomCoords(view, target, container);
        bubble.style.top = `${top}px`;
        bubble.style.left = `${left}px`;
      };

      sync(editorView);

      return {
        update(view) {
          sync(view);
        },
        destroy() {
          bubble.removeEventListener('keydown', handleBubbleKeyDown);
          editorView.dom.removeEventListener('keydown', handleEditorKeyDown);
          bubble.remove();
        },
      };
    },
  });
}
