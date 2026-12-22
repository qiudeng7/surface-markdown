import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  buildDefaultSlashCommands,
  filterSlashCommands,
  type SlashCommand,
  type SlashCommandDeps,
} from './slashCommands';

export interface SlashTrigger {
  from: number;
  to: number;
  query: string;
}

const slashMenuKey = new PluginKey('surface-markdown:slash-menu');

export function detectSlashTrigger(state: EditorState): SlashTrigger | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) {
    return null;
  }
  const { $from } = selection;
  if ($from.parent.type.spec.code || $from.parent.type.name !== 'paragraph') {
    return null;
  }

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC');
  // Only trigger at start of paragraph or right after whitespace (never inside paths like a/b or https://)
  const match = /(?:^|\s)(\/([^\s/]*))$/.exec(textBefore);
  if (!match) {
    return null;
  }

  const token = match[1];
  const query = match[2] ?? '';
  const to = selection.from;
  const from = to - token.length;
  return { from, to, query };
}

export interface SlashMenuOptions extends SlashCommandDeps {
  commands?: SlashCommand[];
}

export function createSlashMenuPlugin(
  container: HTMLElement,
  options: SlashMenuOptions = {},
): Plugin {
  const allCommands = options.commands ?? buildDefaultSlashCommands(options);

  let currentTrigger: SlashTrigger | null = null;
  let filteredCommands: SlashCommand[] = [];
  let activeIndex = 0;
  let dismissedFrom: number | null = null;
  let executeCurrent: ((view: EditorView) => boolean) | null = null;
  let moveSelection: ((delta: number) => boolean) | null = null;
  let closeMenu: (() => void) | null = null;

  return new Plugin({
    key: slashMenuKey,
    props: {
      handleKeyDown(view, event) {
        if (!currentTrigger || filteredCommands.length === 0) {
          return false;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          return moveSelection?.(1) ?? false;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          return moveSelection?.(-1) ?? false;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          return executeCurrent?.(view) ?? false;
        }
        if (event.key === 'Escape') {
          event.preventDefault();
          dismissedFrom = currentTrigger.from;
          closeMenu?.();
          return true;
        }
        return false;
      },
    },
    view(editorView) {
      const menu = document.createElement('div');
      menu.className = 'sm-slash-menu';
      menu.setAttribute('role', 'listbox');
      menu.hidden = true;
      container.appendChild(menu);

      const hide = (): void => {
        currentTrigger = null;
        filteredCommands = [];
        activeIndex = 0;
        menu.hidden = true;
      };

      closeMenu = hide;

      const runCommand = (view: EditorView, cmd: SlashCommand, trigger: SlashTrigger): void => {
        hide();
        dismissedFrom = null;
        void cmd.run({ view, range: { from: trigger.from, to: trigger.to } });
      };

      executeCurrent = (view: EditorView) => {
        if (!currentTrigger || filteredCommands.length === 0) {
          return false;
        }
        const cmd = filteredCommands[activeIndex] ?? filteredCommands[0];
        if (!cmd) {
          return false;
        }
        runCommand(view, cmd, currentTrigger);
        return true;
      };

      const render = (): void => {
        menu.innerHTML = '';
        filteredCommands.forEach((cmd, idx) => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'sm-slash-item';
          item.dataset.commandId = cmd.id;
          if (idx === activeIndex) {
            item.classList.add('is-active');
          }

          const badge = document.createElement('span');
          badge.className = 'sm-slash-badge';
          badge.textContent = cmd.badge;

          const body = document.createElement('span');
          body.className = 'sm-slash-body';

          const label = document.createElement('span');
          label.className = 'sm-slash-label';
          label.textContent = cmd.label;

          const desc = document.createElement('span');
          desc.className = 'sm-slash-desc';
          desc.textContent = cmd.description;

          body.append(label, desc);
          item.append(badge, body);

          item.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            if (currentTrigger) {
              runCommand(editorView, cmd, currentTrigger);
            }
          });

          menu.appendChild(item);
        });
      };

      moveSelection = (delta: number) => {
        if (filteredCommands.length === 0) {
          return false;
        }
        activeIndex = (activeIndex + delta + filteredCommands.length) % filteredCommands.length;
        render();
        const activeEl = menu.querySelector<HTMLElement>('.sm-slash-item.is-active');
        activeEl?.scrollIntoView?.({ block: 'nearest' });
        return true;
      };

      const positionMenu = (view: EditorView, pos: number): void => {
        try {
          const coords = view.coordsAtPos(pos);
          const containerRect = container.getBoundingClientRect();
          const top = coords.bottom - containerRect.top + 6;
          const rawLeft = coords.left - containerRect.left;
          const maxLeft = Math.max(8, container.clientWidth - 260);
          menu.style.top = `${Math.max(8, top)}px`;
          menu.style.left = `${Math.min(Math.max(8, rawLeft), maxLeft)}px`;
        } catch {
          // Ignore in headless environments without layout metrics
        }
      };

      const sync = (view: EditorView): void => {
        if (view.composing) {
          hide();
          return;
        }
        const trigger = detectSlashTrigger(view.state);
        if (!trigger) {
          dismissedFrom = null;
          hide();
          return;
        }
        if (dismissedFrom === trigger.from) {
          hide();
          return;
        }

        const nextFiltered = filterSlashCommands(allCommands, trigger.query);
        if (nextFiltered.length === 0) {
          hide();
          return;
        }

        const queryChanged = currentTrigger?.query !== trigger.query;
        currentTrigger = trigger;
        filteredCommands = nextFiltered;
        if (queryChanged || activeIndex >= filteredCommands.length) {
          activeIndex = 0;
        }

        render();
        menu.hidden = false;
        positionMenu(view, trigger.from);
      };

      const handleOutsideMouseDown = (ev: MouseEvent): void => {
        if (!menu.hidden && ev.target instanceof Node && !menu.contains(ev.target)) {
          hide();
        }
      };

      document.addEventListener('mousedown', handleOutsideMouseDown, true);

      return {
        update(view) {
          sync(view);
        },
        destroy() {
          document.removeEventListener('mousedown', handleOutsideMouseDown, true);
          menu.remove();
          hide();
          executeCurrent = null;
          moveSelection = null;
          closeMenu = null;
        },
      };
    },
  });
}
