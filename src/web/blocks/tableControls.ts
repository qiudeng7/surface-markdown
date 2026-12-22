import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, type EditorState } from 'prosemirror-state';
import { TableMap, isInTable } from 'prosemirror-tables';
import type { EditorView } from 'prosemirror-view';
import { t, type MessageKey } from '../../shared/i18n';
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
} from './tableView';

type ColumnAlignment = 'left' | 'center' | 'right';

interface ActiveTableContext {
  tableNode: PMNode;
  tablePos: number;
  tableStart: number;
  cellNode: PMNode;
  cellPos: number;
}

function findActiveTableContext(state: EditorState): ActiveTableContext | null {
  if (!isInTable(state)) {
    return null;
  }

  const { $from } = state.selection;
  let tableNode: PMNode | null = null;
  let tablePos = -1;
  let cellNode: PMNode | null = null;
  let cellPos = -1;

  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (!cellNode && (node.type.name === 'table_cell' || node.type.name === 'table_header')) {
      cellNode = node;
      cellPos = $from.before(depth);
    }
    if (!tableNode && node.type.name === 'table') {
      tableNode = node;
      tablePos = $from.before(depth);
      break;
    }
  }

  if (!tableNode || !cellNode || tablePos < 0 || cellPos < 0) {
    return null;
  }

  return {
    tableNode,
    tablePos,
    tableStart: tablePos + 1,
    cellNode,
    cellPos,
  };
}

export function setTableColumnAlign(view: EditorView, align: ColumnAlignment): boolean {
  const ctx = findActiveTableContext(view.state);
  if (!ctx) {
    return false;
  }

  const map = TableMap.get(ctx.tableNode);
  const rect = map.findCell(ctx.cellPos - ctx.tableStart);
  const colIndex = rect.left;
  const visited = new Set<number>();
  const tr = view.state.tr;
  let changed = false;

  for (let row = 0; row < map.height; row += 1) {
    const relPos = map.map[row * map.width + colIndex];
    if (visited.has(relPos)) {
      continue;
    }
    visited.add(relPos);

    const absPos = ctx.tableStart + relPos;
    const cell = view.state.doc.nodeAt(absPos);
    if (!cell) {
      continue;
    }

    if (cell.attrs.align !== align) {
      tr.setNodeMarkup(absPos, undefined, { ...cell.attrs, align });
      changed = true;
    }
  }

  if (changed) {
    view.dispatch(tr);
  }
  return changed;
}

interface ControlButtonSpec {
  id: string;
  labelKey: MessageKey;
  titleKey: MessageKey;
  align?: ColumnAlignment;
  danger?: boolean;
  onClick: (view: EditorView) => void;
}

const CONTROL_BUTTONS: ControlButtonSpec[] = [
  {
    id: 'add-row-before',
    labelKey: 'table.addRowBefore',
    titleKey: 'menu.insertRowAbove',
    onClick: (view) => {
      addRowBefore(view.state, view.dispatch);
    },
  },
  {
    id: 'add-row-after',
    labelKey: 'table.addRowAfter',
    titleKey: 'menu.insertRowBelow',
    onClick: (view) => {
      addRowAfter(view.state, view.dispatch);
    },
  },
  {
    id: 'delete-row',
    labelKey: 'table.deleteRow',
    titleKey: 'menu.deleteRow',
    onClick: (view) => {
      deleteRow(view.state, view.dispatch);
    },
  },
  {
    id: 'add-col-before',
    labelKey: 'table.addColBefore',
    titleKey: 'menu.insertColLeft',
    onClick: (view) => {
      addColumnBefore(view.state, view.dispatch);
    },
  },
  {
    id: 'add-col-after',
    labelKey: 'table.addColAfter',
    titleKey: 'menu.insertColRight',
    onClick: (view) => {
      addColumnAfter(view.state, view.dispatch);
    },
  },
  {
    id: 'delete-col',
    labelKey: 'table.deleteCol',
    titleKey: 'menu.deleteCol',
    onClick: (view) => {
      deleteColumn(view.state, view.dispatch);
    },
  },
  {
    id: 'align-left',
    labelKey: 'table.alignLeft',
    titleKey: 'table.alignLeft',
    align: 'left',
    onClick: (view) => {
      setTableColumnAlign(view, 'left');
    },
  },
  {
    id: 'align-center',
    labelKey: 'table.alignCenter',
    titleKey: 'table.alignCenter',
    align: 'center',
    onClick: (view) => {
      setTableColumnAlign(view, 'center');
    },
  },
  {
    id: 'align-right',
    labelKey: 'table.alignRight',
    titleKey: 'table.alignRight',
    align: 'right',
    onClick: (view) => {
      setTableColumnAlign(view, 'right');
    },
  },
  {
    id: 'delete-table',
    labelKey: 'table.deleteTable',
    titleKey: 'menu.deleteTable',
    danger: true,
    onClick: (view) => {
      deleteTable(view.state, view.dispatch);
    },
  },
];

function resolveTableElement(view: EditorView, tablePos: number): HTMLElement | null {
  const dom = view.nodeDOM(tablePos);
  if (dom instanceof HTMLElement) {
    if (dom.tagName === 'TABLE') {
      return dom;
    }
    return dom.querySelector('table') ?? dom;
  }
  return null;
}

export function createTableControlsPlugin(container: HTMLElement): Plugin {
  return new Plugin({
    view(editorView) {
      const bar = document.createElement('div');
      bar.className = 'sm-table-controls';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Table controls');
      bar.hidden = true;
      bar.style.display = 'none';
      bar.dataset.visible = 'false';

      const alignButtons = new Map<ColumnAlignment, HTMLButtonElement>();

      for (const spec of CONTROL_BUTTONS) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = spec.danger ? 'sm-table-ctrl-btn is-danger' : 'sm-table-ctrl-btn';
        button.textContent = t(spec.labelKey);
        button.title = t(spec.titleKey);
        button.dataset.action = spec.id;

        button.addEventListener('mousedown', (event) => {
          event.preventDefault();
        });

        button.addEventListener('click', (event) => {
          event.preventDefault();
          spec.onClick(editorView);
          editorView.focus();
        });

        if (spec.align) {
          alignButtons.set(spec.align, button);
        }

        bar.appendChild(button);
      }

      container.appendChild(bar);

      const hide = () => {
        bar.hidden = true;
        bar.style.display = 'none';
        bar.dataset.visible = 'false';
      };

      const positionBar = (tableEl: HTMLElement | null) => {
        if (!tableEl) {
          return;
        }
        const tableRect = tableEl.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const barHeight = bar.offsetHeight || 28;
        const top = Math.max(0, tableRect.top - containerRect.top + container.scrollTop - barHeight - 6);
        const left = Math.max(0, tableRect.left - containerRect.left + container.scrollLeft);
        bar.style.top = `${top}px`;
        bar.style.left = `${left}px`;
      };

      const sync = (view: EditorView) => {
        const ctx = findActiveTableContext(view.state);
        if (!ctx) {
          hide();
          return;
        }

        const currentAlign = ctx.cellNode.attrs.align as ColumnAlignment | null;
        for (const [align, button] of alignButtons.entries()) {
          const isActive = currentAlign === align;
          button.classList.toggle('is-active', isActive);
          button.dataset.active = String(isActive);
        }

        bar.hidden = false;
        bar.style.display = 'inline-flex';
        bar.dataset.visible = 'true';

        const tableEl = resolveTableElement(view, ctx.tablePos);
        positionBar(tableEl);
      };

      const handleReposition = () => {
        if (bar.dataset.visible === 'true') {
          sync(editorView);
        }
      };

      container.addEventListener('scroll', handleReposition, { passive: true });
      window.addEventListener('resize', handleReposition, { passive: true });

      sync(editorView);

      return {
        update(view) {
          sync(view);
        },
        destroy() {
          container.removeEventListener('scroll', handleReposition);
          window.removeEventListener('resize', handleReposition);
          bar.remove();
        },
      };
    },
  });
}
