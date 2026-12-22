import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { t } from '../../shared/i18n';

export interface FoldingController {
  getFoldedIds(): string[];
  setFoldedIds(view: EditorView, ids: string[]): void;
  toggleAt(view: EditorView, id: string): void;
  expandAll(view: EditorView): void;
}

export interface FoldingPluginOptions {
  initialFoldedIds?: string[];
  onFoldChange?: (foldedIds: string[]) => void;
}

type FoldingAction =
  | { type: 'set'; ids: string[] }
  | { type: 'toggle'; id: string }
  | { type: 'expandAll' };

interface FoldingPluginState {
  foldedIds: Set<string>;
  decorations: DecorationSet;
}

const FOLDING_PLUGIN_KEY = new PluginKey<FoldingPluginState>('surfaceMarkdownFolding');

function normalizeTextPrefix(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 24);
}

export function computeHeadingFoldId(index: number, level: number, text: string): string {
  return `h:${index}:${level}:${normalizeTextPrefix(text)}`;
}

export function computeListItemFoldId(pos: number): string {
  return `li:${pos}`;
}

function isListNode(node: PMNode): boolean {
  return node.type.name === 'bullet_list' || node.type.name === 'ordered_list';
}

function hasNestedList(listItem: PMNode): boolean {
  for (let i = 0; i < listItem.childCount; i += 1) {
    if (isListNode(listItem.child(i))) {
      return true;
    }
  }
  return false;
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) {
    return false;
  }
  for (const item of a) {
    if (!b.has(item)) {
      return false;
    }
  }
  return true;
}

function createFoldToggleWidget(
  id: string,
  isFolded: boolean,
  onToggle: (view: EditorView, id: string) => void,
  label?: string,
): (view: EditorView) => HTMLElement {
  return (view) => {
    const button = document.createElement('button');
    button.type = 'button';
    const kindClass = label ? 'sm-fold-heading-ghost' : 'sm-fold-list-toggle';
    button.className = isFolded
      ? `sm-fold-toggle ${kindClass} is-folded`
      : `sm-fold-toggle ${kindClass}`;
    button.setAttribute('contenteditable', 'false');
    button.setAttribute('data-fold-id', id);
    button.setAttribute('aria-expanded', String(!isFolded));
    button.setAttribute('aria-label', isFolded ? 'Expand section' : 'Collapse section');
    button.textContent = label ?? (isFolded ? '▸' : '·');
    button.title = isFolded ? t('fold.expand') : t('fold.collapse');

    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onToggle(view, id);
    });

    return button;
  };
}

function createFoldBadgeWidget(hiddenCount: number): () => HTMLElement {
  return () => {
    const badge = document.createElement('span');
    badge.className = 'sm-fold-badge';
    badge.setAttribute('contenteditable', 'false');
    badge.setAttribute('data-folded-count', String(hiddenCount));
    badge.textContent = `+${hiddenCount}`;
    return badge;
  };
}

function buildFoldingDecorations(
  doc: PMNode,
  foldedIds: Set<string>,
  onToggle: (view: EditorView, id: string) => void,
): DecorationSet {
  const decorations: Decoration[] = [];

  interface TopLevelBlock {
    node: PMNode;
    pos: number;
    end: number;
  }

  const topBlocks: TopLevelBlock[] = [];
  let offset = 0;
  for (let i = 0; i < doc.childCount; i += 1) {
    const child = doc.child(i);
    topBlocks.push({
      node: child,
      pos: offset,
      end: offset + child.nodeSize,
    });
    offset += child.nodeSize;
  }

  const hiddenTopIndices = new Set<number>();
  let headingIndex = 0;

  for (let i = 0; i < topBlocks.length; i += 1) {
    const block = topBlocks[i];
    if (block.node.type.name !== 'heading') {
      continue;
    }

    const level = Number(block.node.attrs.level) || 1;
    const id = computeHeadingFoldId(headingIndex, level, block.node.textContent);
    headingIndex += 1;

    const isFolded = foldedIds.has(id);

    decorations.push(
      Decoration.widget(block.pos + 1, createFoldToggleWidget(id, isFolded, onToggle, `H${level}`), {
        side: -1,
        key: `fold-toggle:${id}:${isFolded ? '1' : '0'}`,
      }),
    );

    if (isFolded) {
      let hiddenCount = 0;
      for (let j = i + 1; j < topBlocks.length; j += 1) {
        const nextBlock = topBlocks[j];
        if (nextBlock.node.type.name === 'heading') {
          const nextLevel = Number(nextBlock.node.attrs.level) || 1;
          if (nextLevel <= level) {
            break;
          }
        }
        hiddenTopIndices.add(j);
        hiddenCount += 1;
      }

      decorations.push(
        Decoration.node(block.pos, block.end, {
          class: 'sm-is-folded',
          'data-fold-id': id,
        }),
      );

      decorations.push(
        Decoration.widget(block.end - 1, createFoldBadgeWidget(hiddenCount), {
          side: 1,
          key: `fold-badge:${id}:${hiddenCount}`,
        }),
      );
    }
  }

  for (const hiddenIndex of hiddenTopIndices) {
    const block = topBlocks[hiddenIndex];
    decorations.push(
      Decoration.node(block.pos, block.end, {
        class: 'sm-folded-hidden',
      }),
    );
  }

  doc.descendants((node, pos) => {
    if (node.type.name !== 'list_item' || !hasNestedList(node)) {
      return true;
    }

    const id = computeListItemFoldId(pos);
    const isFolded = foldedIds.has(id);
    const firstChild = node.firstChild;

    if (firstChild && firstChild.type.name === 'paragraph') {
      decorations.push(
        Decoration.widget(pos + 2, createFoldToggleWidget(id, isFolded, onToggle), {
          side: -1,
          key: `fold-toggle:${id}:${isFolded ? '1' : '0'}`,
        }),
      );
    }

    if (isFolded) {
      let childPos = pos + 1;
      let hiddenNestedCount = 0;

      for (let i = 0; i < node.childCount; i += 1) {
        const child = node.child(i);
        const childEnd = childPos + child.nodeSize;
        if (isListNode(child)) {
          decorations.push(
            Decoration.node(childPos, childEnd, {
              class: 'sm-folded-hidden',
            }),
          );
          hiddenNestedCount += child.childCount;
        }
        childPos = childEnd;
      }

      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          class: 'sm-is-folded',
          'data-fold-id': id,
        }),
      );

      if (firstChild && firstChild.type.name === 'paragraph') {
        decorations.push(
          Decoration.widget(pos + 1 + firstChild.nodeSize - 1, createFoldBadgeWidget(hiddenNestedCount), {
            side: 1,
            key: `fold-badge:${id}:${hiddenNestedCount}`,
          }),
        );
      }
    }

    return true;
  });

  return DecorationSet.create(doc, decorations);
}

export function createFoldingPlugin(
  options: FoldingPluginOptions = {},
): { plugin: Plugin; controller: FoldingController } {
  const initialSet = new Set(options.initialFoldedIds ?? []);
  let currentFoldedIds = Array.from(initialSet);

  const notifyChange = (nextSet: Set<string>) => {
    currentFoldedIds = Array.from(nextSet);
    options.onFoldChange?.([...currentFoldedIds]);
  };

  const dispatchAction = (view: EditorView, action: FoldingAction) => {
    const tr = view.state.tr.setMeta(FOLDING_PLUGIN_KEY, action);
    view.dispatch(tr);
  };

  const controller: FoldingController = {
    getFoldedIds() {
      return [...currentFoldedIds];
    },
    setFoldedIds(view, ids) {
      dispatchAction(view, { type: 'set', ids });
    },
    toggleAt(view, id) {
      dispatchAction(view, { type: 'toggle', id });
    },
    expandAll(view) {
      dispatchAction(view, { type: 'expandAll' });
    },
  };

  const handleToggle = (view: EditorView, id: string) => {
    controller.toggleAt(view, id);
  };

  const plugin = new Plugin<FoldingPluginState>({
    key: FOLDING_PLUGIN_KEY,
    state: {
      init(_config, instance) {
        const foldedIds = new Set(initialSet);
        currentFoldedIds = Array.from(foldedIds);
        return {
          foldedIds,
          decorations: buildFoldingDecorations(instance.doc, foldedIds, handleToggle),
        };
      },
      apply(tr, prev, _oldState, newState) {
        const action = tr.getMeta(FOLDING_PLUGIN_KEY) as FoldingAction | undefined;
        let nextFoldedIds = prev.foldedIds;
        let changed = false;

        if (action) {
          const candidate = new Set(prev.foldedIds);
          if (action.type === 'set') {
            candidate.clear();
            for (const id of action.ids) {
              if (id) {
                candidate.add(id);
              }
            }
          } else if (action.type === 'toggle') {
            if (candidate.has(action.id)) {
              candidate.delete(action.id);
            } else {
              candidate.add(action.id);
            }
          } else if (action.type === 'expandAll') {
            candidate.clear();
          }

          if (!setsEqual(prev.foldedIds, candidate)) {
            nextFoldedIds = candidate;
            changed = true;
            notifyChange(nextFoldedIds);
          }
        }

        if (!changed && !tr.docChanged) {
          return prev;
        }

        return {
          foldedIds: nextFoldedIds,
          decorations: buildFoldingDecorations(newState.doc, nextFoldedIds, handleToggle),
        };
      },
    },
    props: {
      decorations(state) {
        return FOLDING_PLUGIN_KEY.getState(state)?.decorations ?? DecorationSet.empty;
      },
    },
  });

  return { plugin, controller };
}
