import { Plugin, type Command } from 'prosemirror-state';
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  columnResizing,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  isInTable,
  tableEditing,
} from 'prosemirror-tables';

export {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
};

export function createTableKeymapPlugin(): Plugin {
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) {
          return false;
        }
        if (!isInTable(view.state)) {
          return false;
        }

        if (event.shiftKey) {
          const moved = goToNextCell(-1)(view.state, view.dispatch);
          if (moved) {
            event.preventDefault();
            return true;
          }
          return false;
        }

        if (goToNextCell(1)(view.state, view.dispatch)) {
          event.preventDefault();
          return true;
        }

        if (addRowAfter(view.state, view.dispatch)) {
          goToNextCell(1)(view.state, view.dispatch);
          event.preventDefault();
          return true;
        }

        return false;
      },
    },
  });
}

export const moveTableCellForward: Command = (state, dispatch) => {
  if (!isInTable(state)) {
    return false;
  }
  return goToNextCell(1)(state, dispatch);
};

export const moveTableCellBackward: Command = (state, dispatch) => {
  if (!isInTable(state)) {
    return false;
  }
  return goToNextCell(-1)(state, dispatch);
};

export function createTablePlugins(): Plugin[] {
  return [columnResizing(), tableEditing(), createTableKeymapPlugin()];
}
