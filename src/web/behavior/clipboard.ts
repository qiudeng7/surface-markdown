import { Fragment, Slice, type Node as ProseMirrorNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { parseMarkdownToDoc, serializeDocToMarkdown } from '../core/codec';
import { isSafeHref, sanitizeHtml } from '../core/sanitizer';
import { markdownSchema } from '../core/schema';

export function extractSingleUrl(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return null;
  }
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && isSafeHref(trimmed)) {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

export function insertPlainText(view: EditorView, rawText: string): void {
  const normalized = rawText.replace(/\r\n?/g, '\n');
  if (!normalized) {
    return;
  }

  const { state } = view;
  if (state.selection.$from.parent.type.spec.code) {
    view.dispatch(state.tr.insertText(normalized).scrollIntoView());
    return;
  }

  const lines = normalized.split('\n');
  if (lines.length === 1) {
    const textNode = markdownSchema.text(lines[0]);
    const tr = state.tr
      .replaceSelectionWith(textNode, false)
      .setStoredMarks([])
      .scrollIntoView();
    view.dispatch(tr);
    return;
  }

  const paragraphs = lines.map((line) =>
    markdownSchema.nodes.paragraph.create(null, line ? markdownSchema.text(line) : undefined),
  );
  const slice = new Slice(Fragment.from(paragraphs), 1, 1);
  const tr = state.tr.replaceSelection(slice).setStoredMarks([]).scrollIntoView();
  view.dispatch(tr);
}

export interface SavedImageResult {
  relativePath: string;
  webviewUri?: string | null;
}

export interface ClipboardPluginOptions {
  onSaveImage?: (file: File) => Promise<SavedImageResult | null>;
}

const MARKDOWN_SYNTAX_PATTERNS: RegExp[] = [
  /^#{1,6}\s+\S/m,
  /^[-*+]\s+\S/m,
  /^\d+\.\s+\S/m,
  /^-\s\[[ xX]\]\s+/m,
  /^>\s+\S/m,
  /```/,
  /!?\[[^\]]*\]\([^)]+\)/,
  /\*\*[^*\n]+\*\*/,
  /~~[^~\n]+~~/,
  /`[^`\n]+`/,
  /^\|.+\|\s*$/m,
];

function looksLikeMarkdown(text: string): boolean {
  return MARKDOWN_SYNTAX_PATTERNS.some((re) => re.test(text));
}

function extractImageFiles(dataTransfer: DataTransfer | null): File[] {
  if (!dataTransfer) return [];
  const files: File[] = [];

  if (dataTransfer.files && dataTransfer.files.length > 0) {
    for (const file of Array.from(dataTransfer.files)) {
      if (file.type.startsWith('image/')) {
        files.push(file);
      }
    }
  } else if (dataTransfer.items) {
    for (const item of Array.from(dataTransfer.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }

  return files;
}

function insertSavedImages(
  view: EditorView,
  files: File[],
  onSaveImage: (file: File) => Promise<SavedImageResult | null>,
  insertPos?: number,
): void {
  void (async () => {
    for (const file of files) {
      const saved = await onSaveImage(file);
      if (!saved || !saved.relativePath) {
        continue;
      }

      const imageNode = markdownSchema.nodes.image.create({
        src: saved.relativePath,
        alt: file.name || '',
        title: null,
      });

      const { state } = view;
      const tr =
        typeof insertPos === 'number'
          ? state.tr.insert(
              Math.min(Math.max(insertPos, 0), state.doc.content.size),
              imageNode,
            )
          : state.tr.replaceSelectionWith(imageNode);
      view.dispatch(tr.scrollIntoView());
    }
  })();
}

function sliceToTempDoc(slice: Slice): ProseMirrorNode {
  const nodes: ProseMirrorNode[] = [];
  const inlineBuffer: ProseMirrorNode[] = [];

  const flushInline = () => {
    if (inlineBuffer.length > 0) {
      nodes.push(markdownSchema.nodes.paragraph.create(null, [...inlineBuffer]));
      inlineBuffer.length = 0;
    }
  };

  slice.content.forEach((child) => {
    if (child.isInline) {
      inlineBuffer.push(child);
    } else if (child.type === markdownSchema.nodes.list_item) {
      flushInline();
      nodes.push(markdownSchema.nodes.bullet_list.create({ bullet: '-' }, [child]));
    } else if (child.type === markdownSchema.nodes.table_row) {
      flushInline();
      nodes.push(markdownSchema.nodes.table.create(null, [child]));
    } else if (
      child.type === markdownSchema.nodes.table_cell ||
      child.type === markdownSchema.nodes.table_header
    ) {
      flushInline();
      nodes.push(
        markdownSchema.nodes.table.create(null, [
          markdownSchema.nodes.table_row.create(null, [child]),
        ]),
      );
    } else if (child.type === markdownSchema.nodes.frontmatter) {
      flushInline();
      if (nodes.length === 0) {
        nodes.push(child);
      } else {
        nodes.push(markdownSchema.nodes.code_block.create({ language: 'yaml' }, child.content));
      }
    } else {
      flushInline();
      nodes.push(child);
    }
  });

  flushInline();

  if (nodes.length === 0) {
    nodes.push(markdownSchema.nodes.paragraph.create());
  } else if (nodes.length === 1 && nodes[0].type === markdownSchema.nodes.frontmatter) {
    nodes.push(markdownSchema.nodes.paragraph.create());
  }

  return markdownSchema.nodes.doc.create(null, nodes);
}

export function createClipboardPlugin(options: ClipboardPluginOptions = {}): Plugin {
  const { onSaveImage } = options;
  let forcePlainPasteUntil = 0;

  return new Plugin({
    props: {
      handleKeyDown(_view, event) {
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'v') {
          forcePlainPasteUntil = Date.now() + 500;
        }
        return false;
      },
      transformPastedHTML(html) {
        return sanitizeHtml(html);
      },
      clipboardTextSerializer(slice) {
        const tempDoc = sliceToTempDoc(slice);
        return serializeDocToMarkdown(tempDoc);
      },
      handlePaste(view, event) {
        const data = event.clipboardData;
        if (!data) {
          return false;
        }

        const isPlainPaste = Date.now() <= forcePlainPasteUntil;
        if (isPlainPaste) {
          forcePlainPasteUntil = 0;
          const plainText = data.getData('text/plain');
          event.preventDefault();
          if (plainText) {
            insertPlainText(view, plainText);
          }
          return true;
        }

        const images = extractImageFiles(data);
        if (images.length > 0 && onSaveImage) {
          event.preventDefault();
          insertSavedImages(view, images, onSaveImage);
          return true;
        }

        const html = data.getData('text/html');
        const text = data.getData('text/plain');

        // Inside code blocks / frontmatter / raw_html, let ProseMirror paste plain text verbatim
        if (view.state.selection.$from.parent.type.spec.code) {
          return false;
        }

        // When text is selected and pasted content is a single URL, turn the selection into a link
        if (!view.state.selection.empty && text) {
          const pastedUrl = extractSingleUrl(text);
          const linkMark = markdownSchema.marks.link;
          if (pastedUrl && linkMark) {
            const { from, to } = view.state.selection;
            event.preventDefault();
            const tr = view.state.tr
              .removeMark(from, to, linkMark)
              .addMark(from, to, linkMark.create({ href: pastedUrl }))
              .scrollIntoView();
            view.dispatch(tr);
            return true;
          }
        }

        if (!html && text && looksLikeMarkdown(text)) {
          const parsedDoc = parseMarkdownToDoc(text);
          const isSingleParagraph =
            parsedDoc.childCount === 1 &&
            parsedDoc.firstChild?.type === markdownSchema.nodes.paragraph;

          const slice = isSingleParagraph
            ? new Slice(parsedDoc.firstChild!.content, 0, 0)
            : new Slice(Fragment.from(parsedDoc.content), 0, 0);

          event.preventDefault();
          view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
          return true;
        }

        return false;
      },
      handleDrop(view, event) {
        if (!onSaveImage) {
          return false;
        }

        const images = extractImageFiles(event.dataTransfer);
        if (images.length === 0) {
          return false;
        }

        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        insertSavedImages(view, images, onSaveImage, coords?.pos);
        return true;
      },
    },
  });
}
