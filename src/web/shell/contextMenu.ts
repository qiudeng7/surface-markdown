import { toggleMark } from 'prosemirror-commands';
import type { MarkType } from 'prosemirror-model';
import type { Command, EditorState } from 'prosemirror-state';
import { isInTable } from 'prosemirror-tables';
import type { EditorView } from 'prosemirror-view';
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
} from '../blocks/tableView';
import { serializeDocToMarkdown } from '../core/codec';
import { t } from '../../shared/i18n';

export interface ContextMenuOptions {
  getView: () => EditorView | null;
  onSwitchSource: () => void;
  onOpenSearch: () => void;
}

export interface ContextMenuHandle {
  element: HTMLElement;
  open(x: number, y: number): void;
  close(): void;
  isOpen(): boolean;
  dispose(): void;
}

interface MenuItemSpec {
  id: string;
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  run: () => void;
}

type MenuEntry = MenuItemSpec | { type: 'separator' };

const VIEWPORT_PADDING = 8;

function isMarkActive(state: EditorState, markType: MarkType | undefined): boolean {
  if (!markType) {
    return false;
  }
  const { from, $from, to, empty } = state.selection;
  if (empty) {
    return Boolean(markType.isInSet(state.storedMarks || $from.marks()));
  }
  return state.doc.rangeHasMark(from, to, markType);
}

function serializeSelectionOrDocToMarkdown(state: EditorState): string {
  const { selection, doc, schema } = state;
  if (selection.empty) {
    return serializeDocToMarkdown(doc);
  }

  const slice = selection.content();
  if (slice.content.size === 0) {
    return '';
  }

  try {
    const blockDoc = schema.nodes.doc.createChecked(null, slice.content);
    return serializeDocToMarkdown(blockDoc);
  } catch {
    // Fall through to inline paragraph wrapping
  }

  try {
    const paragraph = schema.nodes.paragraph.createChecked(null, slice.content);
    const inlineDoc = schema.nodes.doc.createChecked(null, [paragraph]);
    return serializeDocToMarkdown(inlineDoc);
  } catch {
    return doc.textBetween(selection.from, selection.to, '\n\n');
  }
}

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
    } catch {
      // Ignore copy fallback errors in restricted environments
    } finally {
      textarea.remove();
    }
  }
}

export function createContextMenu(
  editorContainer: HTMLElement,
  options: ContextMenuOptions,
): ContextMenuHandle {
  let open = false;

  const menu = document.createElement('div');
  menu.className = 'sm-context-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  document.body.appendChild(menu);

  const closeMenu = (): void => {
    if (!open) {
      return;
    }
    open = false;
    menu.hidden = true;
    menu.dataset.open = 'false';
  };

  const runEditorCommand = (command: Command): void => {
    const view = options.getView();
    if (!view) {
      return;
    }
    command(view.state, view.dispatch, view);
    view.focus();
  };

  const buildMenuEntries = (view: EditorView | null): MenuEntry[] => {
    const entries: MenuEntry[] = [];

    if (view) {
      const { state } = view;
      const { marks } = state.schema;

      const formatSpecs: Array<{
        id: string;
        label: string;
        shortcut: string;
        mark: MarkType | undefined;
      }> = [
        { id: 'format-bold', label: t('menu.bold'), shortcut: 'Ctrl+B', mark: marks.strong },
        { id: 'format-italic', label: t('menu.italic'), shortcut: 'Ctrl+I', mark: marks.em },
        { id: 'format-code', label: t('menu.inlineCode'), shortcut: 'Ctrl+`', mark: marks.code },
        { id: 'format-strike', label: t('menu.strikethrough'), shortcut: 'Alt+Shift+5', mark: marks.strike },
      ];

      for (const spec of formatSpecs) {
        if (!spec.mark) continue;
        const cmd = toggleMark(spec.mark);
        entries.push({
          id: spec.id,
          label: spec.label,
          shortcut: spec.shortcut,
          active: isMarkActive(state, spec.mark),
          disabled: !cmd(state),
          run: () => runEditorCommand(cmd),
        });
      }

      if (isInTable(state)) {
        entries.push({ type: 'separator' });
        const tableSpecs: Array<{ id: string; label: string; cmd: Command; danger?: boolean }> = [
          { id: 'table-add-row-before', label: t('menu.insertRowAbove'), cmd: addRowBefore },
          { id: 'table-add-row-after', label: t('menu.insertRowBelow'), cmd: addRowAfter },
          { id: 'table-add-col-before', label: t('menu.insertColLeft'), cmd: addColumnBefore },
          { id: 'table-add-col-after', label: t('menu.insertColRight'), cmd: addColumnAfter },
          { id: 'table-delete-row', label: t('menu.deleteRow'), cmd: deleteRow, danger: true },
          { id: 'table-delete-col', label: t('menu.deleteCol'), cmd: deleteColumn, danger: true },
          { id: 'table-delete-table', label: t('menu.deleteTable'), cmd: deleteTable, danger: true },
        ];

        for (const spec of tableSpecs) {
          entries.push({
            id: spec.id,
            label: spec.label,
            disabled: !spec.cmd(state),
            danger: spec.danger,
            run: () => runEditorCommand(spec.cmd),
          });
        }
      }

      entries.push({ type: 'separator' });
    }

    entries.push(
      {
        id: 'copy-markdown',
        label: t('menu.copyAsMarkdown'),
        disabled: !view,
        run: () => {
          const currentView = options.getView();
          if (!currentView) return;
          const markdown = serializeSelectionOrDocToMarkdown(currentView.state);
          void copyTextToClipboard(markdown);
        },
      },
      {
        id: 'open-search',
        label: t('menu.findAndReplace'),
        shortcut: 'Ctrl+F',
        run: () => options.onOpenSearch(),
      },
      {
        id: 'switch-source',
        label: t('menu.switchToSource'),
        run: () => options.onSwitchSource(),
      },
    );

    return entries;
  };

  const renderEntries = (entries: MenuEntry[]): void => {
    menu.innerHTML = '';
    const fragment = document.createDocumentFragment();

    for (const entry of entries) {
      if ('type' in entry) {
        const sep = document.createElement('div');
        sep.className = 'sm-context-menu-separator';
        sep.setAttribute('role', 'separator');
        fragment.appendChild(sep);
        continue;
      }

      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'sm-context-menu-item';
      item.setAttribute('role', 'menuitem');
      item.dataset.action = entry.id;
      if (entry.active) {
        item.dataset.active = 'true';
      }
      if (entry.danger) {
        item.dataset.danger = 'true';
      }
      if (entry.disabled) {
        item.disabled = true;
      }

      const labelEl = document.createElement('span');
      labelEl.className = 'sm-context-menu-label';
      labelEl.textContent = entry.label;
      item.appendChild(labelEl);

      if (entry.shortcut) {
        const shortcutEl = document.createElement('span');
        shortcutEl.className = 'sm-context-menu-shortcut';
        shortcutEl.textContent = entry.shortcut;
        item.appendChild(shortcutEl);
      }

      item.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (entry.disabled) {
          return;
        }
        closeMenu();
        entry.run();
      });

      fragment.appendChild(item);
    }

    menu.appendChild(fragment);
  };

  const openMenu = (x: number, y: number): void => {
    const view = options.getView();
    renderEntries(buildMenuEntries(view));

    open = true;
    menu.hidden = false;
    menu.dataset.open = 'true';
    menu.style.left = `${Math.max(VIEWPORT_PADDING, x)}px`;
    menu.style.top = `${Math.max(VIEWPORT_PADDING, y)}px`;

    const rect = menu.getBoundingClientRect();
    const viewportWidth = window.innerWidth || 0;
    const viewportHeight = window.innerHeight || 0;

    if (viewportWidth > 0 && viewportHeight > 0) {
      const clampedX = Math.max(
        VIEWPORT_PADDING,
        Math.min(x, viewportWidth - rect.width - VIEWPORT_PADDING),
      );
      const clampedY = Math.max(
        VIEWPORT_PADDING,
        Math.min(y, viewportHeight - rect.height - VIEWPORT_PADDING),
      );
      menu.style.left = `${clampedX}px`;
      menu.style.top = `${clampedY}px`;
    }
  };

  const handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    openMenu(event.clientX, event.clientY);
  };

  const handleDocumentPointerDown = (event: MouseEvent): void => {
    if (!open) return;
    const target = event.target as Node | null;
    if (target && menu.contains(target)) {
      return;
    }
    closeMenu();
  };

  const handleDocumentKeyDown = (event: KeyboardEvent): void => {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      options.getView()?.focus();
    }
  };

  const handleWindowBlurOrScroll = (): void => {
    closeMenu();
  };

  editorContainer.addEventListener('contextmenu', handleContextMenu);
  document.addEventListener('mousedown', handleDocumentPointerDown);
  document.addEventListener('keydown', handleDocumentKeyDown);
  window.addEventListener('blur', handleWindowBlurOrScroll);
  window.addEventListener('scroll', handleWindowBlurOrScroll, true);

  return {
    element: menu,
    open: openMenu,
    close: closeMenu,
    isOpen: () => open,
    dispose(): void {
      editorContainer.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('mousedown', handleDocumentPointerDown);
      document.removeEventListener('keydown', handleDocumentKeyDown);
      window.removeEventListener('blur', handleWindowBlurOrScroll);
      window.removeEventListener('scroll', handleWindowBlurOrScroll, true);
      menu.remove();
    },
  };
}
