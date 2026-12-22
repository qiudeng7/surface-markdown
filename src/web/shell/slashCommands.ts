import { NodeSelection, Selection, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { t } from '../../shared/i18n';
import { markdownSchema } from '../core/schema';

export interface SlashCommandContext {
  view: EditorView;
  range: { from: number; to: number };
}

export interface SlashCommand {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  badge: string;
  run(ctx: SlashCommandContext): void | Promise<void>;
}

export interface SlashCommandDeps {
  pickImage?: () => Promise<{ relativePath: string | null; webviewUri: string | null }>;
}

function replaceBlockWith(
  view: EditorView,
  range: { from: number; to: number },
  buildNodes: () => Parameters<typeof view.state.tr.replaceWith>[2],
  cursorOffset = 1,
): void {
  const { state } = view;
  const $from = state.doc.resolve(range.from);
  const blockStart = $from.before($from.depth);
  const blockEnd = $from.after($from.depth);

  // If the paragraph has other text besides "/query", only delete the slash query and insert after
  const onlySlashText =
    $from.parent.type === markdownSchema.nodes.paragraph &&
    range.from === blockStart + 1 &&
    range.to === blockEnd - 1;

  let tr = state.tr;
  if (onlySlashText) {
    tr = tr.replaceWith(blockStart, blockEnd, buildNodes());
    const pos = Math.min(blockStart + cursorOffset, tr.doc.content.size);
    tr = tr.setSelection(Selection.near(tr.doc.resolve(pos)));
  } else {
    tr = tr.delete(range.from, range.to);
    const mappedEnd = tr.mapping.map(blockEnd);
    tr = tr.insert(mappedEnd, buildNodes());
    const pos = Math.min(mappedEnd + cursorOffset, tr.doc.content.size);
    tr = tr.setSelection(Selection.near(tr.doc.resolve(pos)));
  }

  view.dispatch(tr.scrollIntoView());
  view.focus();
}

function createDefaultTable() {
  const { table, table_row, table_header, table_cell, paragraph } = markdownSchema.nodes;
  const headerRow = table_row.create(null, [
    table_header.create(null, [paragraph.create(null, markdownSchema.text('Column 1'))]),
    table_header.create(null, [paragraph.create(null, markdownSchema.text('Column 2'))]),
    table_header.create(null, [paragraph.create(null, markdownSchema.text('Column 3'))]),
  ]);
  const makeBodyRow = () =>
    table_row.create(null, [
      table_cell.create(null, [paragraph.create()]),
      table_cell.create(null, [paragraph.create()]),
      table_cell.create(null, [paragraph.create()]),
    ]);
  return table.create(null, [headerRow, makeBodyRow(), makeBodyRow()]);
}

export function buildDefaultSlashCommands(deps: SlashCommandDeps = {}): SlashCommand[] {
  return [
    {
      id: 'image',
      label: t('slash.image.label'),
      description: t('slash.image.desc'),
      keywords: ['img', 'image', 'pic', 'photo', 'svg', '图', '图片'],
      badge: 'IMG',
      async run({ view, range }) {
        // Delete "/query" immediately so the editor feels responsive
        const cleanTr = view.state.tr.delete(range.from, range.to);
        view.dispatch(cleanTr);
        const insertPos = cleanTr.mapping.map(range.from);

        if (deps.pickImage) {
          const picked = await deps.pickImage();
          if (!picked.relativePath) {
            view.focus();
            return;
          }
          const imgNode = markdownSchema.nodes.image.create({
            src: picked.relativePath,
            alt: '',
          });
          const safePos = Math.min(insertPos, view.state.doc.content.size);
          view.dispatch(view.state.tr.insert(safePos, imgNode).scrollIntoView());
          view.focus();
          return;
        }

        const imgNode = markdownSchema.nodes.image.create({
          src: 'images/example.png',
          alt: '',
        });
        const safePos = Math.min(insertPos, view.state.doc.content.size);
        let tr = view.state.tr.insert(safePos, imgNode);
        tr = tr.setSelection(NodeSelection.create(tr.doc, safePos)).scrollIntoView();
        view.dispatch(tr);
        view.focus();
      },
    },
    {
      id: 'table',
      label: t('slash.table.label'),
      description: t('slash.table.desc'),
      keywords: ['table', 'grid', '表', '表格'],
      badge: 'TBL',
      run({ view, range }) {
        replaceBlockWith(view, range, () => createDefaultTable(), 3);
      },
    },
    {
      id: 'code',
      label: t('slash.code.label'),
      description: t('slash.code.desc'),
      keywords: ['code', 'fence', 'snippet', '代码', '代码块'],
      badge: '</>',
      run({ view, range }) {
        const { state } = view;
        const $from = state.doc.resolve(range.from);
        const blockStart = $from.before($from.depth);
        const blockEnd = $from.after($from.depth);
        const onlySlashText =
          $from.parent.type === markdownSchema.nodes.paragraph &&
          range.from === blockStart + 1 &&
          range.to === blockEnd - 1;

        const codeNode = markdownSchema.nodes.code_block.create({ language: '' });
        let tr = state.tr;
        let nodePos: number;
        if (onlySlashText) {
          tr = tr.replaceWith(blockStart, blockEnd, codeNode);
          nodePos = blockStart;
        } else {
          tr = tr.delete(range.from, range.to);
          nodePos = tr.mapping.map(blockEnd);
          tr = tr.insert(nodePos, codeNode);
        }
        tr = tr.setSelection(NodeSelection.create(tr.doc, nodePos)).scrollIntoView();
        view.dispatch(tr);
      },
    },
    {
      id: 'h1',
      label: t('slash.h1.label'),
      description: t('slash.h1.desc'),
      keywords: ['h1', 'heading1', 'title', '标题', '一级标题'],
      badge: 'H1',
      run({ view, range }) {
        replaceBlockWith(view, range, () => markdownSchema.nodes.heading.create({ level: 1 }), 1);
      },
    },
    {
      id: 'h2',
      label: t('slash.h2.label'),
      description: t('slash.h2.desc'),
      keywords: ['h2', 'heading2', 'subtitle', '标题', '二级标题'],
      badge: 'H2',
      run({ view, range }) {
        replaceBlockWith(view, range, () => markdownSchema.nodes.heading.create({ level: 2 }), 1);
      },
    },
    {
      id: 'h3',
      label: t('slash.h3.label'),
      description: t('slash.h3.desc'),
      keywords: ['h3', 'heading3', '标题', '三级标题'],
      badge: 'H3',
      run({ view, range }) {
        replaceBlockWith(view, range, () => markdownSchema.nodes.heading.create({ level: 3 }), 1);
      },
    },
    {
      id: 'todo',
      label: t('slash.todo.label'),
      description: t('slash.todo.desc'),
      keywords: ['todo', 'task', 'checkbox', 'check', '任务', '待办'],
      badge: '[ ]',
      run({ view, range }) {
        replaceBlockWith(
          view,
          range,
          () =>
            markdownSchema.nodes.bullet_list.create({ bullet: '-' }, [
              markdownSchema.nodes.list_item.create({ checked: false }, [
                markdownSchema.nodes.paragraph.create(),
              ]),
            ]),
          3,
        );
      },
    },
    {
      id: 'bullet',
      label: t('slash.bullet.label'),
      description: t('slash.bullet.desc'),
      keywords: ['ul', 'bullet', 'list', '列表', '无序列表'],
      badge: '•',
      run({ view, range }) {
        replaceBlockWith(
          view,
          range,
          () =>
            markdownSchema.nodes.bullet_list.create({ bullet: '-' }, [
              markdownSchema.nodes.list_item.create({ checked: null }, [
                markdownSchema.nodes.paragraph.create(),
              ]),
            ]),
          3,
        );
      },
    },
    {
      id: 'ordered',
      label: t('slash.ordered.label'),
      description: t('slash.ordered.desc'),
      keywords: ['ol', 'ordered', 'number', '编号', '有序列表'],
      badge: '1.',
      run({ view, range }) {
        replaceBlockWith(
          view,
          range,
          () =>
            markdownSchema.nodes.ordered_list.create({ start: 1 }, [
              markdownSchema.nodes.list_item.create({ checked: null }, [
                markdownSchema.nodes.paragraph.create(),
              ]),
            ]),
          3,
        );
      },
    },
    {
      id: 'quote',
      label: t('slash.quote.label'),
      description: t('slash.quote.desc'),
      keywords: ['quote', 'blockquote', '引用'],
      badge: '”',
      run({ view, range }) {
        replaceBlockWith(
          view,
          range,
          () =>
            markdownSchema.nodes.blockquote.create(null, [
              markdownSchema.nodes.paragraph.create(),
            ]),
          2,
        );
      },
    },
    {
      id: 'divider',
      label: t('slash.divider.label'),
      description: t('slash.divider.desc'),
      keywords: ['hr', 'divider', 'line', '分割线'],
      badge: '—',
      run({ view, range }) {
        const { state } = view;
        const $from = state.doc.resolve(range.from);
        const blockStart = $from.before($from.depth);
        const blockEnd = $from.after($from.depth);
        const hr = markdownSchema.nodes.horizontal_rule.create();
        const para = markdownSchema.nodes.paragraph.create();
        const onlySlashText =
          $from.parent.type === markdownSchema.nodes.paragraph &&
          range.from === blockStart + 1 &&
          range.to === blockEnd - 1;
        let tr = state.tr;
        if (onlySlashText) {
          tr = tr.replaceWith(blockStart, blockEnd, [hr, para]);
          tr = tr.setSelection(TextSelection.create(tr.doc, blockStart + hr.nodeSize + 1));
        } else {
          tr = tr.delete(range.from, range.to);
          const mappedEnd = tr.mapping.map(blockEnd);
          tr = tr.insert(mappedEnd, [hr, para]);
          tr = tr.setSelection(TextSelection.create(tr.doc, mappedEnd + hr.nodeSize + 1));
        }
        view.dispatch(tr.scrollIntoView());
        view.focus();
      },
    },
  ];
}

export function filterSlashCommands(commands: SlashCommand[], query: string): SlashCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return commands;
  }
  return commands.filter(
    (cmd) =>
      cmd.id.toLowerCase().includes(q) ||
      cmd.badge.toLowerCase().includes(q) ||
      cmd.label.toLowerCase().includes(q) ||
      cmd.description.toLowerCase().includes(q) ||
      cmd.keywords.some((kw) => kw.toLowerCase().includes(q)),
  );
}
