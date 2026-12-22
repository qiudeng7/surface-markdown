import { Plugin, Selection, TextSelection, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

type SegmentKind = 'word' | 'whitespace' | 'punctuation';

interface WordSegment {
  segment: string;
  start: number;
  end: number;
  kind: SegmentKind;
}

interface IntlSegmentData {
  segment: string;
  index: number;
  isWordLike?: boolean;
}

interface IntlSegmenterLike {
  segment(input: string): Iterable<IntlSegmentData>;
}

interface IntlSegmenterConstructor {
  new (
    locales?: string | string[],
    options?: { granularity?: 'grapheme' | 'word' | 'sentence' },
  ): IntlSegmenterLike;
}

const WHITESPACE_RE = /^\s+$/u;
const FALLBACK_TOKEN_RE = /(\s+)|([A-Za-z0-9_]+)|([\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff])|([^\sA-Za-z0-9_\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff])/gu;
const OBJECT_REPLACEMENT_CHAR = '\uFFFC';

let cachedSegmenterCtor: IntlSegmenterConstructor | undefined;
let cachedSegmenter: IntlSegmenterLike | null = null;

function getSegmenter(): IntlSegmenterLike | null {
  const SegmenterCtor = (Intl as { Segmenter?: IntlSegmenterConstructor }).Segmenter;
  if (typeof SegmenterCtor !== 'function') {
    return null;
  }

  if (cachedSegmenterCtor === SegmenterCtor && cachedSegmenter) {
    return cachedSegmenter;
  }

  try {
    cachedSegmenterCtor = SegmenterCtor;
    cachedSegmenter = new SegmenterCtor('zh-CN', { granularity: 'word' });
    return cachedSegmenter;
  } catch {
    cachedSegmenter = null;
    return null;
  }
}

function classifySegment(segment: string, isWordLike?: boolean): SegmentKind {
  if (WHITESPACE_RE.test(segment)) {
    return 'whitespace';
  }
  if (isWordLike) {
    return 'word';
  }
  return 'punctuation';
}

function segmentWithFallback(text: string): WordSegment[] {
  const segments: WordSegment[] = [];
  FALLBACK_TOKEN_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = FALLBACK_TOKEN_RE.exec(text)) !== null) {
    const token = match[0];
    const start = match.index;
    const end = start + token.length;
    let kind: SegmentKind;
    if (match[1]) {
      kind = 'whitespace';
    } else if (match[2] || match[3]) {
      kind = 'word';
    } else {
      kind = 'punctuation';
    }
    segments.push({ segment: token, start, end, kind });
  }

  return segments;
}

function segmentText(text: string): WordSegment[] {
  if (!text) {
    return [];
  }

  const segmenter = getSegmenter();
  if (!segmenter) {
    return segmentWithFallback(text);
  }

  const merged: WordSegment[] = [];
  for (const item of segmenter.segment(text)) {
    const start = item.index;
    const end = start + item.segment.length;
    const kind = classifySegment(item.segment, item.isWordLike);
    const prev = merged[merged.length - 1];

    if (kind === 'whitespace' && prev && prev.kind === 'whitespace') {
      prev.segment += item.segment;
      prev.end = end;
    } else {
      merged.push({ segment: item.segment, start, end, kind });
    }
  }

  return merged;
}

function clampOffset(text: string, offset: number): number {
  if (offset <= 0) return 0;
  if (offset >= text.length) return text.length;
  return offset;
}

export function findPrevWordBoundary(text: string, offset: number): number {
  const pos = clampOffset(text, offset);
  if (pos === 0) {
    return 0;
  }

  const segments = segmentText(text);
  if (segments.length === 0) {
    return 0;
  }

  let idx = segments.length - 1;
  while (idx >= 0 && segments[idx].start >= pos) {
    idx--;
  }

  if (idx < 0) {
    return 0;
  }

  // Skip contiguous whitespace to the left
  while (idx >= 0 && segments[idx].kind === 'whitespace') {
    idx--;
  }

  return idx >= 0 ? segments[idx].start : 0;
}

export function findNextWordBoundary(text: string, offset: number): number {
  const pos = clampOffset(text, offset);
  if (pos >= text.length) {
    return text.length;
  }

  const segments = segmentText(text);
  if (segments.length === 0) {
    return text.length;
  }

  let idx = 0;
  while (idx < segments.length && segments[idx].end <= pos) {
    idx++;
  }

  if (idx >= segments.length) {
    return text.length;
  }

  // Skip contiguous whitespace to the right
  while (idx < segments.length && segments[idx].kind === 'whitespace') {
    idx++;
  }

  return idx < segments.length ? segments[idx].end : text.length;
}

export function findWordRangeAt(text: string, offset: number): { start: number; end: number } {
  if (!text) {
    return { start: 0, end: 0 };
  }

  const segments = segmentText(text);
  if (segments.length === 0) {
    return { start: 0, end: 0 };
  }

  const pos = clampOffset(text, offset);
  if (pos === text.length) {
    const last = segments[segments.length - 1];
    return { start: last.start, end: last.end };
  }

  let idx = 0;
  while (idx < segments.length && segments[idx].end <= pos) {
    idx++;
  }

  const current = segments[idx];
  if (!current) {
    const last = segments[segments.length - 1];
    return { start: last.start, end: last.end };
  }

  // If clicked exactly on a boundary between a word on the left and non-word on the right, prefer the word
  if (pos === current.start && current.kind !== 'word' && idx > 0) {
    const prev = segments[idx - 1];
    if (prev.kind === 'word') {
      return { start: prev.start, end: prev.end };
    }
  }

  return { start: current.start, end: current.end };
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
}

function hasWordModifier(event: KeyboardEvent): boolean {
  if (isMacPlatform()) {
    return event.altKey && !event.ctrlKey && !event.metaKey;
  }
  return event.ctrlKey && !event.altKey && !event.metaKey;
}

function isInCodeBlock(state: EditorState): boolean {
  const { $head } = state.selection;
  for (let d = $head.depth; d >= 1; d--) {
    if ($head.node(d).type.name === 'code_block') {
      return true;
    }
  }
  return false;
}

function getBlockText(state: EditorState): { text: string; blockStart: number; offset: number } | null {
  const { $head } = state.selection;
  if (!$head.parent.isTextblock) {
    return null;
  }

  const parent = $head.parent;
  const text = parent.textBetween(0, parent.content.size, undefined, OBJECT_REPLACEMENT_CHAR);
  return {
    text,
    blockStart: $head.start(),
    offset: $head.parentOffset,
  };
}

function moveWord(view: EditorView, direction: -1 | 1, extend: boolean): boolean {
  const { state } = view;
  const blockInfo = getBlockText(state);
  if (!blockInfo) {
    return false;
  }

  const { selection } = state;
  const { text, blockStart, offset } = blockInfo;
  let targetPos: number | null = null;

  if (direction === -1) {
    if (offset > 0) {
      const prevOffset = findPrevWordBoundary(text, offset);
      targetPos = blockStart + prevOffset;
    } else if (selection.head > 1) {
      const prevSel = Selection.findFrom(state.doc.resolve(selection.head - 1), -1, true);
      if (prevSel) {
        targetPos = prevSel.head;
      }
    }
  } else {
    if (offset < text.length) {
      const nextOffset = findNextWordBoundary(text, offset);
      targetPos = blockStart + nextOffset;
    } else if (selection.head < state.doc.content.size - 1) {
      const nextSel = Selection.findFrom(state.doc.resolve(selection.head + 1), 1, true);
      if (nextSel) {
        targetPos = nextSel.head;
      }
    }
  }

  if (targetPos === null) {
    if (!extend && !selection.empty) {
      const collapsedPos = direction === -1 ? selection.from : selection.to;
      const tr = state.tr.setSelection(TextSelection.create(state.doc, collapsedPos));
      view.dispatch(tr.scrollIntoView());
      return true;
    }
    return true;
  }

  const nextSelection = extend
    ? TextSelection.create(state.doc, selection.anchor, targetPos)
    : TextSelection.create(state.doc, targetPos);

  view.dispatch(state.tr.setSelection(nextSelection).scrollIntoView());
  return true;
}

function deleteWord(view: EditorView, direction: -1 | 1): boolean {
  const { state } = view;
  const { selection } = state;

  if (!selection.empty) {
    view.dispatch(state.tr.deleteSelection().scrollIntoView());
    return true;
  }

  const blockInfo = getBlockText(state);
  if (!blockInfo) {
    return false;
  }

  const { text, blockStart, offset } = blockInfo;

  if (direction === -1) {
    if (offset === 0) {
      return false;
    }
    const prevOffset = findPrevWordBoundary(text, offset);
    const from = blockStart + prevOffset;
    const to = selection.head;
    if (from < to) {
      view.dispatch(state.tr.delete(from, to).scrollIntoView());
      return true;
    }
    return false;
  }

  if (offset >= text.length) {
    return false;
  }
  const nextOffset = findNextWordBoundary(text, offset);
  const from = selection.head;
  const to = blockStart + nextOffset;
  if (from < to) {
    view.dispatch(state.tr.delete(from, to).scrollIntoView());
    return true;
  }
  return false;
}

export function createWordSegmentPlugin(): Plugin {
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (view.composing || isInCodeBlock(view.state)) {
          return false;
        }

        if (!hasWordModifier(event)) {
          return false;
        }

        if (event.key === 'ArrowLeft') {
          if (moveWord(view, -1, event.shiftKey)) {
            event.preventDefault();
            return true;
          }
          return false;
        }

        if (event.key === 'ArrowRight') {
          if (moveWord(view, 1, event.shiftKey)) {
            event.preventDefault();
            return true;
          }
          return false;
        }

        if (event.key === 'Backspace' && !event.shiftKey) {
          if (deleteWord(view, -1)) {
            event.preventDefault();
            return true;
          }
          return false;
        }

        if (event.key === 'Delete' && !event.shiftKey) {
          if (deleteWord(view, 1)) {
            event.preventDefault();
            return true;
          }
          return false;
        }

        return false;
      },

      handleDoubleClick(view, pos, event) {
        if (view.composing) {
          return false;
        }

        const $pos = view.state.doc.resolve(pos);
        if (!$pos.parent.isTextblock) {
          return false;
        }

        for (let d = $pos.depth; d >= 1; d--) {
          if ($pos.node(d).type.name === 'code_block') {
            return false;
          }
        }

        const parent = $pos.parent;
        const text = parent.textBetween(0, parent.content.size, undefined, OBJECT_REPLACEMENT_CHAR);
        if (!text) {
          return false;
        }

        const { start, end } = findWordRangeAt(text, $pos.parentOffset);
        if (start === end) {
          return false;
        }

        const blockStart = $pos.start();
        const selection = TextSelection.create(view.state.doc, blockStart + start, blockStart + end);
        view.dispatch(view.state.tr.setSelection(selection));
        event.preventDefault();
        return true;
      },
    },
  });
}
