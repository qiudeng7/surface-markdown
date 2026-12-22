import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  wrappingInputRule,
} from 'prosemirror-inputrules';
import type { MarkType } from 'prosemirror-model';
import { Plugin, Selection } from 'prosemirror-state';
import { sanitizeHref } from '../core/sanitizer';
import { markdownSchema } from '../core/schema';

function createHeadingRule(): InputRule {
  return textblockTypeInputRule(
    /^(#{1,6})\s$/,
    markdownSchema.nodes.heading,
    (match) => ({ level: match[1].length }),
  );
}

function createBulletListRule(): InputRule {
  return wrappingInputRule(
    /^\s*([-*+])\s$/,
    markdownSchema.nodes.bullet_list,
    (match) => ({ bullet: match[1] }),
  );
}

function createOrderedListRule(): InputRule {
  return wrappingInputRule(
    /^(\d+)\.\s$/,
    markdownSchema.nodes.ordered_list,
    (match) => ({ start: Number(match[1]) || 1 }),
    (match, node) => node.childCount + node.attrs.start === Number(match[1]),
  );
}

function createTaskListRule(): InputRule {
  return new InputRule(/^-\s\[([ xX])\]\s$/, (state, match, start, end) => {
    const checked = match[1].toLowerCase() === 'x';
    const { $from } = state.selection;
    if ($from.parent.type !== markdownSchema.nodes.paragraph) {
      return null;
    }

    // If already inside a list_item, toggle its checked attribute and clear prefix
    for (let d = $from.depth; d >= 1; d--) {
      if ($from.node(d).type === markdownSchema.nodes.list_item) {
        const itemPos = $from.before(d);
        const tr = state.tr
          .delete(start, end)
          .setNodeMarkup(itemPos, undefined, { checked });
        return tr;
      }
    }

    const paragraph = markdownSchema.nodes.paragraph.create();
    const listItem = markdownSchema.nodes.list_item.create({ checked }, [paragraph]);
    const bulletList = markdownSchema.nodes.bullet_list.create({ bullet: '-' }, [listItem]);
    const blockStart = $from.before($from.depth);
    const blockEnd = $from.after($from.depth);
    const tr = state.tr.replaceWith(blockStart, blockEnd, bulletList);
    tr.setSelection(Selection.near(tr.doc.resolve(blockStart + 2)));
    return tr;
  });
}

function createBlockquoteRule(): InputRule {
  return wrappingInputRule(/^\s*>\s$/, markdownSchema.nodes.blockquote);
}

function createHorizontalRule(): InputRule {
  return new InputRule(/^---\s$/, (state, _match, _start, _end) => {
    const { $from } = state.selection;
    if ($from.parent.type !== markdownSchema.nodes.paragraph) {
      return null;
    }
    const blockStart = $from.before($from.depth);
    const blockEnd = $from.after($from.depth);
    const hr = markdownSchema.nodes.horizontal_rule.create();
    const nextPara = markdownSchema.nodes.paragraph.create();
    const tr = state.tr.replaceWith(blockStart, blockEnd, [hr, nextPara]);
    tr.setSelection(Selection.near(tr.doc.resolve(blockStart + hr.nodeSize + 1)));
    return tr;
  });
}

function createCodeBlockRule(): InputRule {
  return textblockTypeInputRule(
    /^```([\w+-]*)\s$/,
    markdownSchema.nodes.code_block,
    (match) => ({ language: match[1] || '' }),
  );
}

function createInlineMarkRule(regex: RegExp, markType: MarkType): InputRule {
  return new InputRule(regex, (state, match, start, end) => {
    if (state.selection.$from.parent.type.spec.code) {
      return null;
    }

    const innerText = match[2];
    if (!innerText) {
      return null;
    }

    const prefixLen = match[1]?.length ?? 0;
    const markStart = start + prefixLen;
    const tr = state.tr;
    tr.replaceWith(markStart, end, markdownSchema.text(innerText, [markType.create()]));
    tr.removeStoredMark(markType);
    return tr;
  });
}

function createImageInputRule(): InputRule {
  return new InputRule(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/, (state, match, start, end) => {
    if (state.selection.$from.parent.type.spec.code) {
      return null;
    }
    const alt = match[1] ?? '';
    const src = match[2]?.trim() ?? '';
    const title = match[3] ?? null;
    if (!src) {
      return null;
    }
    const imageNode = markdownSchema.nodes.image.create({ src, alt, title });
    return state.tr.replaceWith(start, end, imageNode);
  });
}

function createLinkInputRule(): InputRule {
  return new InputRule(/(^|[^!])\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/, (state, match, start, end) => {
    if (state.selection.$from.parent.type.spec.code) {
      return null;
    }
    const prefixLen = match[1]?.length ?? 0;
    const text = match[2];
    const rawHref = match[3]?.trim() ?? '';
    const title = match[4] ?? null;
    const safeHref = sanitizeHref(rawHref);
    if (!text || !safeHref) {
      return null;
    }
    const linkMark = markdownSchema.marks.link.create({ href: safeHref, title });
    const tr = state.tr.replaceWith(start + prefixLen, end, markdownSchema.text(text, [linkMark]));
    tr.removeStoredMark(markdownSchema.marks.link);
    return tr;
  });
}

export function createMarkdownInputRulesPlugin(): Plugin {
  const rules: InputRule[] = [
    createHeadingRule(),
    createTaskListRule(),
    createBulletListRule(),
    createOrderedListRule(),
    createBlockquoteRule(),
    createHorizontalRule(),
    createCodeBlockRule(),
    createImageInputRule(),
    createLinkInputRule(),
    // Inline rules: **bold** must precede *italic*
    createInlineMarkRule(/(^|[^*])\*\*([^*\n]+)\*\*$/, markdownSchema.marks.strong),
    createInlineMarkRule(/(^|[^*])\*([^*\n]+)\*$/, markdownSchema.marks.em),
    createInlineMarkRule(/(^|[^`])`([^`\n]+)`$/, markdownSchema.marks.code),
    createInlineMarkRule(/(^|[^~])~~([^~\n]+)~~$/, markdownSchema.marks.strike),
  ];

  const basePlugin = inputRules({ rules });
  const baseHandleTextInput = basePlugin.props.handleTextInput;

  return new Plugin({
    state: basePlugin.spec.state,
    props: {
      ...basePlugin.props,
      handleTextInput(view, from, to, text, def) {
        if (view.composing) {
          return false;
        }
        return baseHandleTextInput
          ? baseHandleTextInput.call(basePlugin, view, from, to, text, def)
          : false;
      },
    },
  });
}
