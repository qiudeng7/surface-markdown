import type { Mark, Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { t } from '../../shared/i18n';
import { sanitizeHref } from '../core/sanitizer';

export interface LinkHoverCardOptions {
  onOpenLink: (href: string) => void;
}

interface HoveredLinkTarget {
  anchor: HTMLAnchorElement;
  from: number;
  to: number;
  href: string;
  title: string;
}

const linkHoverCardKey = new PluginKey('surface-markdown:link-hover-card');

function findLinkRangeAtPos(
  doc: PMNode,
  pos: number,
  expectedHref: string,
): { from: number; to: number; mark: Mark } | null {
  const linkMarkType = doc.type.schema.marks.link;
  if (!linkMarkType) {
    return null;
  }
  const safePos = Math.min(Math.max(pos, 0), doc.content.size);
  const $pos = doc.resolve(safePos);
  const parent = $pos.parent;
  const parentStart = $pos.start();

  let offset = 0;
  let found: { from: number; to: number; mark: Mark } | null = null;

  for (let i = 0; i < parent.childCount; i += 1) {
    const child = parent.child(i);
    const childStart = parentStart + offset;
    const childEnd = childStart + child.nodeSize;
    const mark = child.marks.find((m) => m.type === linkMarkType);

    if (mark && safePos >= childStart && safePos <= childEnd) {
      let from = childStart;
      let to = childEnd;

      let prevStart = childStart;
      for (let j = i - 1; j >= 0; j -= 1) {
        const prev = parent.child(j);
        prevStart -= prev.nodeSize;
        if (prev.marks.some((m) => m.eq(mark))) {
          from = prevStart;
        } else {
          break;
        }
      }

      let nextEnd = childEnd;
      for (let j = i + 1; j < parent.childCount; j += 1) {
        const next = parent.child(j);
        if (next.marks.some((m) => m.eq(mark))) {
          nextEnd += next.nodeSize;
          to = nextEnd;
        } else {
          break;
        }
      }

      found = { from, to, mark };
      if (String(mark.attrs.href ?? '') === expectedHref) {
        return found;
      }
    }
    offset += child.nodeSize;
  }

  return found;
}

function formatDisplayHref(href: string): string {
  const clean = href.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  return clean.length > 42 ? `${clean.slice(0, 39)}...` : clean;
}

export function createLinkHoverCardPlugin(
  container: HTMLElement,
  options: LinkHoverCardOptions,
): Plugin {
  return new Plugin({
    key: linkHoverCardKey,
    view(editorView) {
      const card = document.createElement('div');
      card.className = 'sm-link-hover-card';
      card.hidden = true;

      // Compact preview row (default on hover)
      const previewRow = document.createElement('div');
      previewRow.className = 'sm-link-hover-row';

      const hrefText = document.createElement('span');
      hrefText.className = 'sm-link-hover-url';

      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'sm-link-hover-btn';
      openBtn.dataset.action = 'open';
      openBtn.textContent = t('link.open');
      openBtn.title = t('link.openTitle');

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'sm-link-hover-btn';
      editBtn.dataset.action = 'edit';
      editBtn.textContent = t('link.edit');

      const unlinkBtn = document.createElement('button');
      unlinkBtn.type = 'button';
      unlinkBtn.className = 'sm-link-hover-btn is-danger';
      unlinkBtn.dataset.action = 'unlink';
      unlinkBtn.textContent = t('link.unlink');

      previewRow.append(hrefText, openBtn, editBtn, unlinkBtn);

      // Compact inline edit row (shown only when user clicks Edit)
      const editRow = document.createElement('div');
      editRow.className = 'sm-link-hover-edit';
      editRow.hidden = true;

      const hrefInput = document.createElement('input');
      hrefInput.type = 'text';
      hrefInput.className = 'sm-link-hover-input';
      hrefInput.dataset.field = 'href';
      hrefInput.placeholder = 'https://...';

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'sm-link-hover-btn is-primary';
      saveBtn.dataset.action = 'save';
      saveBtn.textContent = t('link.save');

      editRow.append(hrefInput, saveBtn);
      card.append(previewRow, editRow);
      container.appendChild(card);

      let current: HoveredLinkTarget | null = null;
      let isEditing = false;
      let hideTimer: ReturnType<typeof setTimeout> | null = null;

      const clearHideTimer = (): void => {
        if (hideTimer !== null) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }
      };

      const hide = (): void => {
        clearHideTimer();
        current = null;
        isEditing = false;
        card.hidden = true;
        previewRow.hidden = false;
        editRow.hidden = true;
      };

      const scheduleHide = (): void => {
        if (isEditing) {
          return;
        }
        clearHideTimer();
        hideTimer = setTimeout(() => {
          hideTimer = null;
          if (!isEditing) {
            hide();
          }
        }, 180);
      };

      const positionCard = (anchor: HTMLAnchorElement): void => {
        const rect = anchor.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const top = rect.bottom - containerRect.top + 6;
        const rawLeft = rect.left - containerRect.left;
        const maxLeft = Math.max(8, container.clientWidth - 320);
        card.style.top = `${Math.max(4, top)}px`;
        card.style.left = `${Math.min(Math.max(8, rawLeft), maxLeft)}px`;
      };

      const showForAnchor = (anchor: HTMLAnchorElement): void => {
        const rawHref = anchor.getAttribute('href')?.trim() || '';
        if (!rawHref) {
          return;
        }
        let pos: number;
        try {
          pos = editorView.posAtDOM(anchor, 0);
        } catch {
          return;
        }
        const range = findLinkRangeAtPos(editorView.state.doc, pos, rawHref);
        if (!range) {
          return;
        }
        clearHideTimer();
        current = {
          anchor,
          from: range.from,
          to: range.to,
          href: String(range.mark.attrs.href ?? rawHref),
          title: String(range.mark.attrs.title ?? ''),
        };
        isEditing = false;
        previewRow.hidden = false;
        editRow.hidden = true;
        hrefText.textContent = formatDisplayHref(current.href);
        hrefText.title = current.href;
        hrefInput.value = current.href;
        card.hidden = false;
        positionCard(anchor);
      };

      const applyEdit = (): void => {
        if (!current) {
          return;
        }
        const safeHref = sanitizeHref(hrefInput.value.trim());
        if (!safeHref) {
          hrefInput.classList.add('is-invalid');
          return;
        }
        hrefInput.classList.remove('is-invalid');
        const linkMarkType = editorView.state.schema.marks.link;
        if (!linkMarkType) {
          return;
        }
        const tr = editorView.state.tr
          .removeMark(current.from, current.to, linkMarkType)
          .addMark(
            current.from,
            current.to,
            linkMarkType.create({
              href: safeHref,
              title: current.title || null,
            }),
          );
        editorView.dispatch(tr);
        hide();
        editorView.focus();
      };

      const handleEditorMouseOver = (event: MouseEvent): void => {
        if (isEditing) {
          return;
        }
        const target = event.target as HTMLElement | null;
        const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
        if (anchor && editorView.dom.contains(anchor)) {
          showForAnchor(anchor);
        }
      };

      const handleEditorMouseOut = (event: MouseEvent): void => {
        if (isEditing || !current) {
          return;
        }
        const target = event.target as HTMLElement | null;
        const related = event.relatedTarget as Node | null;
        if (related && (card.contains(related) || current.anchor.contains(related))) {
          return;
        }
        if (target?.closest?.('a[href]') === current.anchor) {
          scheduleHide();
        }
      };

      const handleCardMouseEnter = (): void => {
        clearHideTimer();
      };

      const handleCardMouseLeave = (): void => {
        scheduleHide();
      };

      const handleOpenClick = (ev: MouseEvent): void => {
        ev.preventDefault();
        if (!current) {
          return;
        }
        const safe = sanitizeHref(current.href);
        if (safe) {
          options.onOpenLink(safe);
        }
      };

      const handleEditClick = (ev: MouseEvent): void => {
        ev.preventDefault();
        if (!current) {
          return;
        }
        clearHideTimer();
        isEditing = true;
        previewRow.hidden = true;
        editRow.hidden = false;
        hrefInput.value = current.href;
        hrefInput.classList.remove('is-invalid');
        hrefInput.focus();
        hrefInput.select();
      };

      const handleUnlinkClick = (ev: MouseEvent): void => {
        ev.preventDefault();
        if (!current) {
          return;
        }
        const linkMarkType = editorView.state.schema.marks.link;
        if (linkMarkType) {
          editorView.dispatch(editorView.state.tr.removeMark(current.from, current.to, linkMarkType));
        }
        hide();
        editorView.focus();
      };

      const handleSaveClick = (ev: MouseEvent): void => {
        ev.preventDefault();
        applyEdit();
      };

      const handleInputKeyDown = (ev: KeyboardEvent): void => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          applyEdit();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          hide();
          editorView.focus();
        }
      };

      const handleDocMouseDown = (ev: MouseEvent): void => {
        if (isEditing && ev.target instanceof Node && !card.contains(ev.target)) {
          hide();
        }
      };

      editorView.dom.addEventListener('mouseover', handleEditorMouseOver);
      editorView.dom.addEventListener('mouseout', handleEditorMouseOut);
      card.addEventListener('mouseenter', handleCardMouseEnter);
      card.addEventListener('mouseleave', handleCardMouseLeave);
      openBtn.addEventListener('click', handleOpenClick);
      editBtn.addEventListener('click', handleEditClick);
      unlinkBtn.addEventListener('click', handleUnlinkClick);
      saveBtn.addEventListener('click', handleSaveClick);
      hrefInput.addEventListener('keydown', handleInputKeyDown);
      document.addEventListener('mousedown', handleDocMouseDown, true);

      return {
        update(view: EditorView) {
          if (current && !isEditing && !view.dom.contains(current.anchor)) {
            hide();
          }
        },
        destroy() {
          clearHideTimer();
          editorView.dom.removeEventListener('mouseover', handleEditorMouseOver);
          editorView.dom.removeEventListener('mouseout', handleEditorMouseOut);
          card.removeEventListener('mouseenter', handleCardMouseEnter);
          card.removeEventListener('mouseleave', handleCardMouseLeave);
          openBtn.removeEventListener('click', handleOpenClick);
          editBtn.removeEventListener('click', handleEditClick);
          unlinkBtn.removeEventListener('click', handleUnlinkClick);
          saveBtn.removeEventListener('click', handleSaveClick);
          hrefInput.removeEventListener('keydown', handleInputKeyDown);
          document.removeEventListener('mousedown', handleDocMouseDown, true);
          card.remove();
        },
      };
    },
  });
}
