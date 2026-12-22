import type { Node as ProseMirrorNode } from 'prosemirror-model';
import { Selection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

export interface OutlineHeading {
  id: string;
  level: number;
  text: string;
  pos: number;
}

export interface OutlinePanelOptions {
  getView: () => EditorView | null;
  initialOpen?: boolean;
  onToggle?: (open: boolean) => void;
}

export interface OutlinePanelHandle {
  element: HTMLElement;
  toggle(): void;
  setOpen(open: boolean): void;
  isOpen(): boolean;
  update(doc: ProseMirrorNode): void;
  dispose(): void;
}

function slugifyHeading(text: string, fallbackIndex: number): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return slug || `heading-${fallbackIndex}`;
}

export function extractHeadings(doc: ProseMirrorNode): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  const usedCounts = new Map<string, number>();

  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') {
      return true;
    }

    const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 1));
    const text = node.textContent.trim();
    const baseId = slugifyHeading(text, headings.length + 1);
    const seen = usedCounts.get(baseId) ?? 0;
    usedCounts.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}-${seen}`;

    headings.push({ id, level, text, pos });
    return false;
  });

  return headings;
}

function scrollHeadingIntoView(view: EditorView, pos: number): void {
  const docSize = view.state.doc.content.size;
  const targetPos = Math.min(Math.max(pos + 1, 0), docSize);
  const resolved = view.state.doc.resolve(targetPos);
  const selection = Selection.near(resolved);

  const tr = view.state.tr.setSelection(selection).scrollIntoView();
  view.dispatch(tr);

  const nodeDom = view.nodeDOM(pos);
  const scrollTarget =
    nodeDom instanceof HTMLElement
      ? nodeDom
      : nodeDom?.parentElement ??
        (() => {
          try {
            const domAt = view.domAtPos(targetPos);
            return domAt.node instanceof HTMLElement ? domAt.node : domAt.node.parentElement;
          } catch {
            return null;
          }
        })();

  if (scrollTarget && typeof scrollTarget.scrollIntoView === 'function') {
    scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  view.focus();
}

export function createOutlinePanel(
  container: HTMLElement,
  options: OutlinePanelOptions,
): OutlinePanelHandle {
  let open = Boolean(options.initialOpen);

  const root = document.createElement('aside');
  root.className = 'sm-outline';
  root.dataset.open = String(open);
  root.setAttribute('aria-label', 'Document Outline');

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'sm-outline-toggle';
  toggleBtn.dataset.action = 'toggle-outline';
  toggleBtn.setAttribute('aria-expanded', String(open));
  toggleBtn.title = 'Toggle Document Outline';
  toggleBtn.textContent = 'Outline';

  const panel = document.createElement('div');
  panel.className = 'sm-outline-panel';
  panel.hidden = !open;

  const header = document.createElement('div');
  header.className = 'sm-outline-header';

  const title = document.createElement('span');
  title.className = 'sm-outline-title';
  title.textContent = 'Outline';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sm-outline-close';
  closeBtn.dataset.action = 'close-outline';
  closeBtn.setAttribute('aria-label', 'Close Outline');
  closeBtn.title = 'Close Outline';
  closeBtn.textContent = '×';

  header.append(title, closeBtn);

  const list = document.createElement('ul');
  list.className = 'sm-outline-list';

  const emptyEl = document.createElement('div');
  emptyEl.className = 'sm-outline-empty';
  emptyEl.textContent = 'No headings';

  panel.append(header, list, emptyEl);
  root.append(toggleBtn, panel);
  container.appendChild(root);

  const setOpen = (nextOpen: boolean): void => {
    const normalized = Boolean(nextOpen);
    if (normalized === open) {
      return;
    }
    open = normalized;
    root.dataset.open = String(open);
    panel.hidden = !open;
    toggleBtn.setAttribute('aria-expanded', String(open));
    options.onToggle?.(open);
  };

  const toggle = (): void => {
    setOpen(!open);
  };

  const handleToggleClick = (): void => {
    toggle();
  };

  const handleCloseClick = (): void => {
    setOpen(false);
  };

  const handleListClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    const itemBtn = target?.closest<HTMLButtonElement>('.sm-outline-item');
    if (!itemBtn) {
      return;
    }

    const pos = Number(itemBtn.dataset.pos);
    if (!Number.isFinite(pos)) {
      return;
    }

    const view = options.getView();
    if (!view) {
      return;
    }

    scrollHeadingIntoView(view, pos);
  };

  const update = (doc: ProseMirrorNode): void => {
    const headings = extractHeadings(doc);
    list.innerHTML = '';

    if (headings.length === 0) {
      list.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    list.hidden = false;
    emptyEl.hidden = true;

    const fragment = document.createDocumentFragment();
    for (const heading of headings) {
      const li = document.createElement('li');
      li.className = 'sm-outline-entry';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sm-outline-item';
      btn.dataset.level = String(heading.level);
      btn.dataset.pos = String(heading.pos);
      btn.dataset.headingId = heading.id;
      btn.textContent = heading.text || '(Untitled heading)';
      btn.title = heading.text || '(Untitled heading)';

      li.appendChild(btn);
      fragment.appendChild(li);
    }

    list.appendChild(fragment);
  };

  toggleBtn.addEventListener('click', handleToggleClick);
  closeBtn.addEventListener('click', handleCloseClick);
  list.addEventListener('click', handleListClick);

  const initialView = options.getView();
  if (initialView) {
    update(initialView.state.doc);
  }

  return {
    element: root,
    toggle,
    setOpen,
    isOpen: () => open,
    update,
    dispose(): void {
      toggleBtn.removeEventListener('click', handleToggleClick);
      closeBtn.removeEventListener('click', handleCloseClick);
      list.removeEventListener('click', handleListClick);
      root.remove();
    },
  };
}
