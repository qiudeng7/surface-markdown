import { describe, expect, it } from 'vitest';
import { parseMarkdownToDoc, serializeDocToMarkdown } from '../src/web/core/codec';
import { markdownSchema } from '../src/web/core/schema';

describe('codec', () => {
  it('空文档至少包含一个空 paragraph，且序列化回空字符串', () => {
    const doc = parseMarkdownToDoc('');
    expect(doc.childCount).toBe(1);
    expect(doc.firstChild?.type).toBe(markdownSchema.nodes.paragraph);
    expect(doc.firstChild?.content.size).toBe(0);
    expect(serializeDocToMarkdown(doc)).toBe('');
  });

  it('往返保真 YAML Frontmatter 与正文', () => {
    const md = [
      '---',
      'title: Surface Markdown',
      'tags:',
      '  - vscode',
      '  - markdown',
      '---',
      '',
      '# 标题一',
      '',
      '正文内容。',
    ].join('\n');

    const doc = parseMarkdownToDoc(md);
    expect(doc.firstChild?.type).toBe(markdownSchema.nodes.frontmatter);
    expect(doc.firstChild?.textContent).toContain('title: Surface Markdown');

    const output = serializeDocToMarkdown(doc);
    expect(output).toContain('---\ntitle: Surface Markdown');
    expect(output).toContain('# 标题一');
    expect(output).toContain('正文内容。');

    // 二次往返一致
    expect(serializeDocToMarkdown(parseMarkdownToDoc(output))).toBe(output);
  });

  it('往返保真 Raw HTML 块（details 与注释）', () => {
    const md = [
      '<!-- 顶部注释 -->',
      '',
      '<details><summary>展开</summary>内容</details>',
      '',
      '普通段落',
    ].join('\n');

    const doc = parseMarkdownToDoc(md);
    expect(doc.child(0).type).toBe(markdownSchema.nodes.raw_html);
    expect(doc.child(1).type).toBe(markdownSchema.nodes.raw_html);
    expect(doc.child(2).type).toBe(markdownSchema.nodes.paragraph);

    const output = serializeDocToMarkdown(doc);
    expect(output).toContain('<!-- 顶部注释 -->');
    expect(output).toContain('<details><summary>展开</summary>内容</details>');
    expect(serializeDocToMarkdown(parseMarkdownToDoc(output))).toBe(output);
  });

  it('支持 1-6 级标题、引用、分割线与带语言标记的围栏代码块', () => {
    const md = [
      '# H1',
      '',
      '### H3',
      '',
      '###### H6',
      '',
      '> 引用段落',
      '',
      '---',
      '',
      '```ts',
      'const x: number = 42;',
      '```',
    ].join('\n');

    const doc = parseMarkdownToDoc(md);
    expect(doc.child(0).type).toBe(markdownSchema.nodes.heading);
    expect(doc.child(0).attrs.level).toBe(1);
    expect(doc.child(1).attrs.level).toBe(3);
    expect(doc.child(2).attrs.level).toBe(6);
    expect(doc.child(3).type).toBe(markdownSchema.nodes.blockquote);
    expect(doc.child(4).type).toBe(markdownSchema.nodes.horizontal_rule);
    expect(doc.child(5).type).toBe(markdownSchema.nodes.code_block);
    expect(doc.child(5).attrs.language).toBe('ts');
    expect(doc.child(5).textContent).toBe('const x: number = 42;');

    const output = serializeDocToMarkdown(doc);
    expect(output).toContain('```ts\nconst x: number = 42;\n```');
    expect(serializeDocToMarkdown(parseMarkdownToDoc(output))).toBe(output);
  });

  it('支持无序列表、有序列表起始号、嵌套列表与 GFM 任务列表', () => {
    const md = [
      '- 第一项',
      '  - 子项 A',
      '- 第二项',
      '',
      '3. 第三条',
      '4. 第四条',
      '',
      '- [ ] 待办任务',
      '- [x] 已完成任务',
    ].join('\n');

    const doc = parseMarkdownToDoc(md);
    const bulletList = doc.child(0);
    expect(bulletList.type).toBe(markdownSchema.nodes.bullet_list);
    expect(bulletList.attrs.bullet).toBe('-');
    expect(bulletList.child(0).childCount).toBe(2); // paragraph + nested bullet_list

    const orderedList = doc.child(1);
    expect(orderedList.type).toBe(markdownSchema.nodes.ordered_list);
    expect(orderedList.attrs.start).toBe(3);

    const taskList = doc.child(2);
    expect(taskList.child(0).attrs.checked).toBe(false);
    expect(taskList.child(1).attrs.checked).toBe(true);

    const output = serializeDocToMarkdown(doc);
    expect(output).toContain('- [ ] 待办任务');
    expect(output).toContain('- [x] 已完成任务');
    expect(output).toContain('3. 第三条');
    expect(serializeDocToMarkdown(parseMarkdownToDoc(output))).toBe(output);
  });

  it('支持 GFM 表格与列对齐属性', () => {
    const md = [
      '| 左对齐 | 居中 | 右对齐 | 默认 |',
      '| :--- | :---: | ---: | --- |',
      '| A | B | C | D |',
    ].join('\n');

    const doc = parseMarkdownToDoc(md);
    const table = doc.firstChild!;
    expect(table.type).toBe(markdownSchema.nodes.table);

    const headerRow = table.child(0);
    expect(headerRow.child(0).type).toBe(markdownSchema.nodes.table_header);
    expect(headerRow.child(0).attrs.align).toBe('left');
    expect(headerRow.child(1).attrs.align).toBe('center');
    expect(headerRow.child(2).attrs.align).toBe('right');
    expect(headerRow.child(3).attrs.align).toBe(null);

    const bodyRow = table.child(1);
    expect(bodyRow.child(0).type).toBe(markdownSchema.nodes.table_cell);

    const output = serializeDocToMarkdown(doc);
    const reparsed = parseMarkdownToDoc(output);
    const reparsedHeader = reparsed.firstChild!.child(0);
    expect(reparsedHeader.child(0).attrs.align).toBe('left');
    expect(reparsedHeader.child(1).attrs.align).toBe('center');
    expect(reparsedHeader.child(2).attrs.align).toBe('right');
    expect(reparsedHeader.child(3).attrs.align).toBe(null);
  });

  it('支持行内样式、链接、图片与硬换行', () => {
    const md =
      '**粗体** *斜体* ~~删除~~ `code` [示例](https://example.com "标题") ![图](./a.png "说明")';

    const doc = parseMarkdownToDoc(md);
    const para = doc.firstChild!;
    expect(para.type).toBe(markdownSchema.nodes.paragraph);

    const output = serializeDocToMarkdown(doc);
    expect(output).toContain('**粗体**');
    expect(output).toContain('*斜体*');
    expect(output).toContain('~~删除~~');
    expect(output).toContain('`code`');
    expect(output).toContain('[示例](https://example.com "标题")');
    expect(output).toContain('![图](./a.png "说明")');
    expect(serializeDocToMarkdown(parseMarkdownToDoc(output))).toBe(output);
  });

  it('中文全角标点紧邻加粗时自动补空格，不输出 &#x...; 实体且往返保持加粗', () => {
    const { doc, paragraph } = markdownSchema.nodes;
    const strong = markdownSchema.marks.strong.create();
    const documentNode = doc.create(null, [
      paragraph.create(null, [
        markdownSchema.text('通过'),
        markdownSchema.text('过滤（Filtering）', [strong]),
        markdownSchema.text('与'),
        markdownSchema.text('打分（Scoring）', [strong]),
        markdownSchema.text('来实现'),
      ]),
    ]);

    const output = serializeDocToMarkdown(documentNode);
    expect(output).not.toContain('&#x');
    expect(output).toBe('通过**过滤（Filtering）** 与**打分（Scoring）** 来实现');

    // 重新解析后两个加粗都完整保留
    const reparsed = parseMarkdownToDoc(output);
    const strongTexts: string[] = [];
    reparsed.descendants((node) => {
      if (node.isText && node.marks.some((m) => m.type.name === 'strong')) {
        strongTexts.push(node.text || '');
      }
      return true;
    });
    expect(strongTexts).toEqual(['过滤（Filtering）', '打分（Scoring）']);
  });
});
