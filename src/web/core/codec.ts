import type {
  AlignType,
  BlockContent,
  DefinitionContent,
  Heading,
  List,
  ListItem,
  Node as MdastNode,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
  Table,
  TableCell,
  TableRow,
  Yaml,
} from 'mdast';
import { Mark, Node as ProseMirrorNode } from 'prosemirror-model';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { markdownSchema } from './schema';

type BulletChar = '-' | '*' | '+';

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml']);

function createStringifier(bullet: BulletChar = '-') {
  return unified()
    .use(remarkGfm)
    .use(remarkFrontmatter, ['yaml'])
    .use(remarkStringify, {
      bullet,
      fence: '`',
      fences: true,
      emphasis: '*',
      strong: '*',
      rule: '-',
      listItemIndent: 'one',
    });
}

function createEmptyParagraph(): ProseMirrorNode {
  return markdownSchema.nodes.paragraph.create();
}

function detectListBullet(listNode: List, source: string): BulletChar {
  const offset = listNode.position?.start?.offset;
  if (typeof offset === 'number' && offset >= 0 && offset < source.length) {
    const ch = source[offset];
    if (ch === '-' || ch === '*' || ch === '+') {
      return ch;
    }
  }
  return '-';
}

function parseInlineNodes(
  children: readonly PhrasingContent[],
  activeMarks: readonly Mark[],
): ProseMirrorNode[] {
  const result: ProseMirrorNode[] = [];

  for (const child of children) {
    switch (child.type) {
      case 'text': {
        if (child.value) {
          result.push(markdownSchema.text(child.value, activeMarks));
        }
        break;
      }
      case 'strong': {
        const nextMarks = markdownSchema.marks.strong.create().addToSet(activeMarks);
        result.push(...parseInlineNodes(child.children, nextMarks));
        break;
      }
      case 'emphasis': {
        const nextMarks = markdownSchema.marks.em.create().addToSet(activeMarks);
        result.push(...parseInlineNodes(child.children, nextMarks));
        break;
      }
      case 'delete': {
        const nextMarks = markdownSchema.marks.strike.create().addToSet(activeMarks);
        result.push(...parseInlineNodes(child.children, nextMarks));
        break;
      }
      case 'inlineCode': {
        if (child.value) {
          const codeMarks = markdownSchema.marks.code.create().addToSet(activeMarks);
          result.push(markdownSchema.text(child.value, codeMarks));
        }
        break;
      }
      case 'link': {
        const linkMark = markdownSchema.marks.link.create({
          href: child.url || '',
          title: child.title ?? null,
        });
        const nextMarks = linkMark.addToSet(activeMarks);
        result.push(...parseInlineNodes(child.children, nextMarks));
        break;
      }
      case 'image': {
        result.push(
          markdownSchema.nodes.image.create(
            {
              src: child.url || '',
              alt: child.alt || '',
              title: child.title ?? null,
            },
            null,
            activeMarks,
          ),
        );
        break;
      }
      case 'break': {
        result.push(markdownSchema.nodes.hard_break.create(null, null, activeMarks));
        break;
      }
      case 'html': {
        const trimmed = child.value.trim();
        if (/^<br\s*\/?>$/i.test(trimmed)) {
          result.push(markdownSchema.nodes.hard_break.create(null, null, activeMarks));
        } else if (child.value) {
          result.push(markdownSchema.text(child.value, activeMarks));
        }
        break;
      }
      default: {
        // Fallback for unhandled phrasing nodes (e.g. footnoteReference, linkReference)
        const fallback = child as { value?: string; children?: PhrasingContent[] };
        if (Array.isArray(fallback.children)) {
          result.push(...parseInlineNodes(fallback.children, activeMarks));
        } else if (typeof fallback.value === 'string' && fallback.value) {
          result.push(markdownSchema.text(fallback.value, activeMarks));
        }
        break;
      }
    }
  }

  return result;
}

function parseListItem(item: ListItem, source: string): ProseMirrorNode {
  const blocks: ProseMirrorNode[] = [];
  for (const child of item.children) {
    const parsed = parseBlockNode(child, source);
    if (parsed) {
      blocks.push(parsed);
    }
  }

  if (blocks.length === 0 || blocks[0].type !== markdownSchema.nodes.paragraph) {
    blocks.unshift(createEmptyParagraph());
  }

  const checked = typeof item.checked === 'boolean' ? item.checked : null;
  return markdownSchema.nodes.list_item.create({ checked }, blocks);
}

function parseTable(table: Table): ProseMirrorNode {
  const alignments = table.align ?? [];
  const rows: ProseMirrorNode[] = [];

  for (let rowIndex = 0; rowIndex < table.children.length; rowIndex++) {
    const row = table.children[rowIndex];
    const cellType =
      rowIndex === 0 ? markdownSchema.nodes.table_header : markdownSchema.nodes.table_cell;
    const cells: ProseMirrorNode[] = row.children.map((cell, colIndex) => {
      const inlineNodes = parseInlineNodes(cell.children, []);
      const paragraph = markdownSchema.nodes.paragraph.create(null, inlineNodes);
      const align = alignments[colIndex] ?? null;
      return cellType.create({ align }, [paragraph]);
    });

    if (cells.length > 0) {
      rows.push(markdownSchema.nodes.table_row.create(null, cells));
    }
  }

  if (rows.length === 0) {
    return createEmptyParagraph();
  }

  return markdownSchema.nodes.table.create(null, rows);
}

function parseBlockNode(node: RootContent, source: string): ProseMirrorNode | null {
  switch (node.type) {
    case 'paragraph': {
      const inline = parseInlineNodes(node.children, []);
      return markdownSchema.nodes.paragraph.create(null, inline);
    }
    case 'heading': {
      const level = Math.min(6, Math.max(1, node.depth));
      const inline = parseInlineNodes(node.children, []);
      return markdownSchema.nodes.heading.create({ level }, inline);
    }
    case 'blockquote': {
      const blocks: ProseMirrorNode[] = [];
      for (const child of node.children) {
        const parsed = parseBlockNode(child, source);
        if (parsed) {
          blocks.push(parsed);
        }
      }
      if (blocks.length === 0) {
        blocks.push(createEmptyParagraph());
      }
      return markdownSchema.nodes.blockquote.create(null, blocks);
    }
    case 'thematicBreak': {
      return markdownSchema.nodes.horizontal_rule.create();
    }
    case 'code': {
      const textNode = node.value ? markdownSchema.text(node.value) : null;
      return markdownSchema.nodes.code_block.create(
        { language: node.lang || '' },
        textNode,
      );
    }
    case 'html': {
      const textNode = node.value ? markdownSchema.text(node.value) : null;
      return markdownSchema.nodes.raw_html.create(null, textNode);
    }
    case 'list': {
      const items = node.children.map((item) => parseListItem(item, source));
      if (items.length === 0) {
        return createEmptyParagraph();
      }
      if (node.ordered) {
        return markdownSchema.nodes.ordered_list.create(
          { start: node.start ?? 1 },
          items,
        );
      }
      const bullet = detectListBullet(node, source);
      return markdownSchema.nodes.bullet_list.create({ bullet }, items);
    }
    case 'table': {
      return parseTable(node);
    }
    case 'definition': {
      // Preserve reference link definitions as raw text paragraph so content is never lost.
      const titlePart = node.title ? ` "${node.title}"` : '';
      const raw = `[${node.identifier}]: ${node.url}${titlePart}`;
      return markdownSchema.nodes.raw_html.create(null, markdownSchema.text(raw));
    }
    default: {
      return null;
    }
  }
}

export function parseMarkdownToDoc(markdown: string): ProseMirrorNode {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const root = parser.parse(normalized) as Root;

  let frontmatterNode: ProseMirrorNode | null = null;
  const blocks: ProseMirrorNode[] = [];

  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i];
    if (i === 0 && child.type === 'yaml') {
      const textNode = child.value ? markdownSchema.text(child.value) : null;
      frontmatterNode = markdownSchema.nodes.frontmatter.create(null, textNode);
      continue;
    }
    const parsed = parseBlockNode(child, normalized);
    if (parsed) {
      blocks.push(parsed);
    }
  }

  if (blocks.length === 0) {
    blocks.push(createEmptyParagraph());
  }

  const docChildren = frontmatterNode ? [frontmatterNode, ...blocks] : blocks;
  return markdownSchema.nodes.doc.create(null, docChildren);
}

// --- Serialization (ProseMirror -> mdast -> Markdown) ---

const MARK_ORDER = ['link', 'strike', 'strong', 'em'] as const;

function wrapWithMarks(node: PhrasingContent, marks: readonly Mark[]): PhrasingContent {
  const ordered = [...marks].sort((a, b) => {
    const ia = MARK_ORDER.indexOf(a.type.name as (typeof MARK_ORDER)[number]);
    const ib = MARK_ORDER.indexOf(b.type.name as (typeof MARK_ORDER)[number]);
    return (ib === -1 ? 99 : ib) - (ia === -1 ? 99 : ia);
  });

  let current: PhrasingContent = node;
  for (const mark of ordered) {
    switch (mark.type.name) {
      case 'em':
        current = { type: 'emphasis', children: [current] };
        break;
      case 'strong':
        current = { type: 'strong', children: [current] };
        break;
      case 'strike':
        current = { type: 'delete', children: [current] };
        break;
      case 'link':
        current = {
          type: 'link',
          url: String(mark.attrs.href || ''),
          title: mark.attrs.title ?? null,
          children: [current],
        };
        break;
      default:
        break;
    }
  }
  return current;
}

function canMergeWrappers(a: PhrasingContent, b: PhrasingContent): boolean {
  if (a.type !== b.type) {
    return false;
  }
  if (a.type === 'strong' || a.type === 'emphasis' || a.type === 'delete') {
    return true;
  }
  if (a.type === 'link' && b.type === 'link') {
    return a.url === b.url && (a.title ?? null) === (b.title ?? null);
  }
  return false;
}

function mergeAdjacentPhrasing(items: PhrasingContent[]): PhrasingContent[] {
  const merged: PhrasingContent[] = [];

  for (const item of items) {
    const prev = merged[merged.length - 1];
    if (prev && canMergeWrappers(prev, item)) {
      const prevParent = prev as { children: PhrasingContent[] };
      const nextParent = item as { children: PhrasingContent[] };
      prevParent.children = mergeAdjacentPhrasing([
        ...prevParent.children,
        ...nextParent.children,
      ]);
    } else if (prev && prev.type === 'text' && item.type === 'text') {
      prev.value += item.value;
    } else {
      merged.push(item);
    }
  }

  return merged;
}

const UNICODE_PUNCT_OR_SYMBOL = /[\p{P}\p{S}]/u;
const WORD_LIKE_CHAR = /[^\s\p{P}\p{S}]/u;

function extractPhrasingText(node: PhrasingContent): string {
  if ('value' in node && typeof node.value === 'string') {
    return node.value;
  }
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.map((child) => extractPhrasingText(child as PhrasingContent)).join('');
  }
  return '';
}

function isEmphasisLike(node: PhrasingContent): boolean {
  return node.type === 'strong' || node.type === 'emphasis' || node.type === 'delete';
}

function padCjkEmphasisBoundaries(items: PhrasingContent[]): PhrasingContent[] {
  const result = items.map((item) => {
    if ('children' in item && Array.isArray(item.children)) {
      return {
        ...item,
        children: padCjkEmphasisBoundaries(item.children as PhrasingContent[]),
      } as PhrasingContent;
    }
    return item.type === 'text' ? { ...item } : item;
  });

  for (let i = 0; i < result.length; i += 1) {
    const curr = result[i];
    if (!isEmphasisLike(curr)) {
      continue;
    }
    const innerText = extractPhrasingText(curr);
    if (!innerText) {
      continue;
    }

    const firstChar = Array.from(innerText)[0] ?? '';
    const lastChar = Array.from(innerText).at(-1) ?? '';

    const prev = result[i - 1];
    if (prev && prev.type === 'text' && prev.value.length > 0 && UNICODE_PUNCT_OR_SYMBOL.test(firstChar)) {
      const prevLast = Array.from(prev.value).at(-1) ?? '';
      if (WORD_LIKE_CHAR.test(prevLast)) {
        prev.value = `${prev.value} `;
      }
    }

    const next = result[i + 1];
    if (next && next.type === 'text' && next.value.length > 0 && UNICODE_PUNCT_OR_SYMBOL.test(lastChar)) {
      const nextFirst = Array.from(next.value)[0] ?? '';
      if (WORD_LIKE_CHAR.test(nextFirst)) {
        next.value = ` ${next.value}`;
      }
    }
  }

  return result;
}

function serializeInlineContent(parent: ProseMirrorNode): PhrasingContent[] {
  const raw: PhrasingContent[] = [];

  parent.forEach((child) => {
    if (child.isText) {
      const text = child.text || '';
      if (!text) return;

      const hasCode = child.marks.some((m) => m.type === markdownSchema.marks.code);
      if (hasCode) {
        const nonCodeMarks = child.marks.filter((m) => m.type !== markdownSchema.marks.code);
        raw.push(wrapWithMarks({ type: 'inlineCode', value: text }, nonCodeMarks));
      } else {
        raw.push(wrapWithMarks({ type: 'text', value: text }, child.marks));
      }
      return;
    }

    if (child.type === markdownSchema.nodes.hard_break) {
      raw.push({ type: 'break' });
      return;
    }

    if (child.type === markdownSchema.nodes.image) {
      const img: PhrasingContent = {
        type: 'image',
        url: String(child.attrs.src || ''),
        alt: String(child.attrs.alt || ''),
        title: child.attrs.title ?? null,
      };
      raw.push(wrapWithMarks(img, child.marks));
    }
  });

  return padCjkEmphasisBoundaries(mergeAdjacentPhrasing(raw));
}

function toValidAlign(value: unknown): AlignType {
  if (value === 'left' || value === 'right' || value === 'center') {
    return value;
  }
  return null;
}

function serializeTable(node: ProseMirrorNode): Table {
  const align: AlignType[] = [];
  const rows: TableRow[] = [];

  node.forEach((rowNode, _offset, rowIndex) => {
    const cells: TableCell[] = [];
    rowNode.forEach((cellNode) => {
      if (rowIndex === 0) {
        align.push(toValidAlign(cellNode.attrs.align));
      }

      const cellPhrasing: PhrasingContent[] = [];
      cellNode.forEach((block, _bOffset, blockIndex) => {
        if (blockIndex > 0) {
          cellPhrasing.push({ type: 'break' });
        }
        cellPhrasing.push(...serializeInlineContent(block));
      });
      cells.push({
        type: 'tableCell',
        children: cellPhrasing,
      });
    });

    rows.push({
      type: 'tableRow',
      children: cells,
    });
  });

  return {
    type: 'table',
    align,
    children: rows,
  };
}

function serializeBlockNode(node: ProseMirrorNode): BlockContent | DefinitionContent | Yaml | null {
  switch (node.type.name) {
    case 'frontmatter': {
      return {
        type: 'yaml',
        value: node.textContent,
      };
    }
    case 'paragraph': {
      const paragraph: Paragraph = {
        type: 'paragraph',
        children: serializeInlineContent(node),
      };
      return paragraph;
    }
    case 'heading': {
      const depth = Math.min(6, Math.max(1, Number(node.attrs.level) || 1)) as Heading['depth'];
      const heading: Heading = {
        type: 'heading',
        depth,
        children: serializeInlineContent(node),
      };
      return heading;
    }
    case 'blockquote': {
      const children: Array<BlockContent | DefinitionContent> = [];
      node.forEach((child) => {
        const serialized = serializeBlockNode(child);
        if (serialized && serialized.type !== 'yaml') {
          children.push(serialized);
        }
      });
      return {
        type: 'blockquote',
        children,
      };
    }
    case 'horizontal_rule': {
      return { type: 'thematicBreak' };
    }
    case 'code_block': {
      return {
        type: 'code',
        lang: node.attrs.language ? String(node.attrs.language) : null,
        value: node.textContent,
      };
    }
    case 'raw_html': {
      return {
        type: 'html',
        value: node.textContent,
      };
    }
    case 'ordered_list': {
      const items: ListItem[] = [];
      node.forEach((itemNode) => {
        items.push(serializeListItem(itemNode));
      });
      return {
        type: 'list',
        ordered: true,
        start: typeof node.attrs.start === 'number' ? node.attrs.start : 1,
        spread: false,
        children: items,
      };
    }
    case 'bullet_list': {
      const items: ListItem[] = [];
      node.forEach((itemNode) => {
        items.push(serializeListItem(itemNode));
      });
      return {
        type: 'list',
        ordered: false,
        spread: false,
        children: items,
      };
    }
    case 'table': {
      return serializeTable(node);
    }
    default: {
      return null;
    }
  }
}

function serializeListItem(node: ProseMirrorNode): ListItem {
  const children: Array<BlockContent | DefinitionContent> = [];
  node.forEach((child) => {
    const serialized = serializeBlockNode(child);
    if (serialized && serialized.type !== 'yaml') {
      children.push(serialized);
    }
  });

  const item: ListItem = {
    type: 'listItem',
    spread: false,
    children,
  };

  if (node.attrs.checked === true || node.attrs.checked === false) {
    item.checked = node.attrs.checked;
  }

  return item;
}

function findPreferredBullet(doc: ProseMirrorNode): BulletChar {
  let detected: BulletChar | null = null;
  doc.descendants((node) => {
    if (detected) return false;
    if (node.type === markdownSchema.nodes.bullet_list) {
      const b = node.attrs.bullet;
      if (b === '-' || b === '*' || b === '+') {
        detected = b;
        return false;
      }
    }
    return true;
  });
  return detected ?? '-';
}

export function serializeDocToMarkdown(doc: ProseMirrorNode): string {
  // Empty document with a single empty paragraph serializes to empty string
  if (
    doc.childCount === 1 &&
    doc.firstChild?.type === markdownSchema.nodes.paragraph &&
    doc.firstChild.content.size === 0
  ) {
    return '';
  }

  const children: RootContent[] = [];
  doc.forEach((child, _offset, index) => {
    // If the doc has only frontmatter followed by a single empty placeholder paragraph, omit the empty paragraph
    if (
      doc.childCount === 2 &&
      index === 1 &&
      doc.firstChild?.type === markdownSchema.nodes.frontmatter &&
      child.type === markdownSchema.nodes.paragraph &&
      child.content.size === 0
    ) {
      return;
    }
    const serialized = serializeBlockNode(child);
    if (serialized) {
      children.push(serialized as RootContent);
    }
  });

  const root: Root = {
    type: 'root',
    children,
  };

  const bullet = findPreferredBullet(doc);
  const stringifier = createStringifier(bullet);
  const result = String(stringifier.stringify(root as MdastNode & Root));
  return result.replace(/\n$/, '');
}
