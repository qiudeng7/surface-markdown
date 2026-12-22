import { Schema, type MarkSpec, type NodeSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';

const pmTableNodes = tableNodes({
  tableGroup: 'block',
  cellContent: 'block+',
  cellAttributes: {
    align: {
      default: null,
      getFromDOM(dom) {
        return (dom as HTMLElement).style.textAlign || dom.getAttribute('align') || null;
      },
      setDOMAttr(value, attrs) {
        if (value) {
          attrs.style = `${attrs.style ? `${attrs.style};` : ''}text-align:${value}`;
        }
      },
    },
  },
});

const nodes: Record<string, NodeSpec> = {
  doc: {
    content: 'frontmatter? block+',
  },
  frontmatter: {
    content: 'text*',
    marks: '',
    code: true,
    defining: true,
    isolating: true,
    parseDOM: [{ tag: 'pre[data-type="frontmatter"]', preserveWhitespace: 'full' }],
    toDOM() {
      return ['pre', { 'data-type': 'frontmatter', class: 'sm-frontmatter' }, ['code', 0]];
    },
  },
  paragraph: {
    content: 'inline*',
    group: 'block',
    parseDOM: [{ tag: 'p' }],
    toDOM() {
      return ['p', 0];
    },
  },
  heading: {
    attrs: { level: { default: 1 } },
    content: 'inline*',
    group: 'block',
    defining: true,
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
      tag: `h${level}`,
      attrs: { level },
    })),
    toDOM(node) {
      return [`h${node.attrs.level}`, 0];
    },
  },
  blockquote: {
    content: 'block+',
    group: 'block',
    defining: true,
    parseDOM: [{ tag: 'blockquote' }],
    toDOM() {
      return ['blockquote', 0];
    },
  },
  horizontal_rule: {
    group: 'block',
    parseDOM: [{ tag: 'hr' }],
    toDOM() {
      return ['hr'];
    },
  },
  code_block: {
    content: 'text*',
    marks: '',
    group: 'block',
    code: true,
    defining: true,
    attrs: {
      language: { default: '' },
    },
    parseDOM: [
      {
        tag: 'pre',
        preserveWhitespace: 'full',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          if (el.getAttribute('data-type') === 'frontmatter' || el.getAttribute('data-type') === 'raw_html') {
            return false;
          }
          const code = el.querySelector('code');
          const cls = code?.className || el.getAttribute('data-language') || '';
          const match = /language-([\w+-]+)/.exec(cls);
          return { language: match ? match[1] : el.getAttribute('data-language') || '' };
        },
      },
    ],
    toDOM(node) {
      const lang = String(node.attrs.language || '');
      return [
        'pre',
        { 'data-language': lang, class: 'sm-code-block' },
        ['code', lang ? { class: `language-${lang}` } : {}, 0],
      ];
    },
  },
  raw_html: {
    content: 'text*',
    marks: '',
    group: 'block',
    code: true,
    defining: true,
    isolating: true,
    parseDOM: [{ tag: 'pre[data-type="raw_html"]', preserveWhitespace: 'full' }],
    toDOM() {
      return ['pre', { 'data-type': 'raw_html', class: 'sm-raw-html' }, ['code', 0]];
    },
  },
  ordered_list: {
    content: 'list_item+',
    group: 'block',
    attrs: { start: { default: 1 } },
    parseDOM: [
      {
        tag: 'ol',
        getAttrs(dom) {
          const start = (dom as HTMLElement).getAttribute('start');
          return { start: start ? Number(start) || 1 : 1 };
        },
      },
    ],
    toDOM(node) {
      return node.attrs.start === 1 ? ['ol', 0] : ['ol', { start: node.attrs.start }, 0];
    },
  },
  bullet_list: {
    content: 'list_item+',
    group: 'block',
    attrs: { bullet: { default: '-' } },
    parseDOM: [{ tag: 'ul' }],
    toDOM() {
      return ['ul', 0];
    },
  },
  list_item: {
    content: 'paragraph block*',
    defining: true,
    attrs: {
      checked: { default: null },
    },
    parseDOM: [
      {
        tag: 'li',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          const attr = el.getAttribute('data-checked');
          if (attr === 'true') return { checked: true };
          if (attr === 'false') return { checked: false };
          return { checked: null };
        },
      },
    ],
    toDOM(node) {
      if (node.attrs.checked === true || node.attrs.checked === false) {
        return [
          'li',
          {
            'data-task-item': 'true',
            'data-checked': String(node.attrs.checked),
            class: 'sm-task-item',
          },
          0,
        ];
      }
      return ['li', 0];
    },
  },
  ...pmTableNodes,
  text: {
    group: 'inline',
  },
  hard_break: {
    inline: true,
    group: 'inline',
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM() {
      return ['br'];
    },
  },
  image: {
    inline: true,
    attrs: {
      src: {},
      alt: { default: '' },
      title: { default: null },
    },
    group: 'inline',
    draggable: true,
    parseDOM: [
      {
        tag: 'img[src]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return {
            src: el.getAttribute('src') || '',
            alt: el.getAttribute('alt') || '',
            title: el.getAttribute('title'),
          };
        },
      },
    ],
    toDOM(node) {
      const attrs: Record<string, string> = {
        src: node.attrs.src,
        alt: node.attrs.alt || '',
      };
      if (node.attrs.title) {
        attrs.title = node.attrs.title;
      }
      return ['img', attrs];
    },
  },
};

const marks: Record<string, MarkSpec> = {
  link: {
    attrs: {
      href: {},
      title: { default: null },
    },
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs(dom) {
          const el = dom as HTMLElement;
          return {
            href: el.getAttribute('href') || '',
            title: el.getAttribute('title'),
          };
        },
      },
    ],
    toDOM(mark) {
      const attrs: Record<string, string> = { href: mark.attrs.href };
      if (mark.attrs.title) {
        attrs.title = mark.attrs.title;
      }
      return ['a', attrs, 0];
    },
  },
  em: {
    parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }],
    toDOM() {
      return ['em', 0];
    },
  },
  strong: {
    parseDOM: [
      { tag: 'strong' },
      { tag: 'b', getAttrs: (node) => (node as HTMLElement).style.fontWeight !== 'normal' && null },
      { style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[5-9]\d{2,})$/.test(String(v)) && null },
    ],
    toDOM() {
      return ['strong', 0];
    },
  },
  strike: {
    parseDOM: [{ tag: 's' }, { tag: 'del' }, { style: 'text-decoration=line-through' }],
    toDOM() {
      return ['del', 0];
    },
  },
  code: {
    code: true,
    excludes: '_',
    parseDOM: [{ tag: 'code' }],
    toDOM() {
      return ['code', 0];
    },
  },
};

export const markdownSchema = new Schema({ nodes, marks });
