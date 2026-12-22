import { EditorState } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { parseMarkdownToDoc, serializeDocToMarkdown } from '../src/web/core/codec';
import {
  createIncrementalSerializer,
  IncrementalMarkdownSerializer,
} from '../src/web/core/incrementalCodec';
import { markdownSchema } from '../src/web/core/schema';

describe('IncrementalMarkdownSerializer', () => {
  it('空文档、含中间空段落文档与仅含 Frontmatter 的文档序列化结果与全量一致', () => {
    const serializer = createIncrementalSerializer();

    const emptyDoc = parseMarkdownToDoc('');
    expect(serializer.serialize(emptyDoc)).toBe(serializeDocToMarkdown(emptyDoc));
    expect(serializer.serialize(emptyDoc)).toBe('');

    const fmOnlyDoc = parseMarkdownToDoc('---\ntitle: Only FM\n---\n');
    expect(serializer.serialize(fmOnlyDoc)).toBe(serializeDocToMarkdown(fmOnlyDoc));

    const docWithEmptyMid = markdownSchema.nodes.doc.create(null, [
      markdownSchema.nodes.paragraph.create(null, markdownSchema.text('第一段')),
      markdownSchema.nodes.paragraph.create(),
      markdownSchema.nodes.paragraph.create(null, markdownSchema.text('第二段')),
    ]);
    expect(serializer.serialize(docWithEmptyMid)).toBe(serializeDocToMarkdown(docWithEmptyMid));
  });

  it('包含 Frontmatter、标题、段落、列表、表格、代码块的文档序列化与全量完全一致', () => {
    const md = [
      '---',
      'title: Surface Markdown',
      'tags:',
      '  - editor',
      '  - performance',
      '---',
      '',
      '# 一级标题',
      '',
      '这是一个包含 **粗体**、*斜体*、`行内代码` 和 [链接](https://example.com) 的段落。',
      '',
      '- 无序项一',
      '  - 嵌套子项',
      '- 无序项二',
      '',
      '1. 有序项一',
      '2. 有序项二',
      '',
      '- [ ] 未完成任务',
      '- [x] 已完成任务',
      '',
      '| 列一 | 列二 | 列三 |',
      '| :--- | :---: | ---: |',
      '| A | B | C |',
      '',
      '```ts',
      'export function add(a: number, b: number): number {',
      '  return a + b;',
      '}',
      '```',
      '',
      '> 引用段落内容',
      '',
      '---',
      '',
      '<!-- 末尾注释 -->',
    ].join('\n');

    const doc = parseMarkdownToDoc(md);
    const serializer = new IncrementalMarkdownSerializer();

    const incrementalOutput = serializer.serialize(doc);
    const fullOutput = serializeDocToMarkdown(doc);
    expect(incrementalOutput).toBe(fullOutput);

    const firstStats = serializer.getStats();
    expect(firstStats.hits).toBe(0);
    expect(firstStats.misses).toBe(doc.childCount);

    // 未修改再次序列化：100% 命中缓存
    expect(serializer.serialize(doc)).toBe(fullOutput);
    const secondStats = serializer.getStats();
    expect(secondStats.hits).toBe(doc.childCount);
    expect(secondStats.misses).toBe(doc.childCount);
  });

  it('修改单个顶层块时，其余未改动块 100% 命中 WeakMap 缓存', () => {
    const md = [
      '---',
      'title: Cache Test',
      '---',
      '',
      '# 标题',
      '',
      '第一段正文',
      '',
      '第二段正文',
      '',
      '```js',
      'console.log(1);',
      '```',
    ].join('\n');

    let state = EditorState.create({ doc: parseMarkdownToDoc(md) });
    const serializer = createIncrementalSerializer();

    // 首次序列化：5 个块全部 miss
    const totalBlocks = state.doc.childCount;
    expect(totalBlocks).toBe(5);
    expect(serializer.serialize(state.doc)).toBe(serializeDocToMarkdown(state.doc));
    expect(serializer.getStats()).toEqual({ hits: 0, misses: 5 });

    // 修改第 3 个块（index = 2，"第一段正文"）
    let targetPos = 0;
    for (let i = 0; i < 2; i++) {
      targetPos += state.doc.child(i).nodeSize;
    }
    const insertPos = targetPos + 1 + state.doc.child(2).content.size;
    state = state.apply(state.tr.insertText('（已编辑）', insertPos));

    const updatedMd = serializer.serialize(state.doc);
    expect(updatedMd).toBe(serializeDocToMarkdown(state.doc));
    expect(updatedMd).toContain('第一段正文（已编辑）');

    // 4 个未改动的块 100% 命中，仅 1 个被修改的块 miss
    expect(serializer.getStats()).toEqual({
      hits: totalBlocks - 1,
      misses: totalBlocks + 1,
    });
  });

  it('百段长文档多次编辑保持高缓存命中率且与全量序列化一致', () => {
    const blockCount = 120;
    const blocks: string[] = ['---\ntitle: Long Document\n---', '# 长文档性能基准'];
    for (let i = 0; i < blockCount; i++) {
      if (i % 10 === 0) {
        blocks.push(`## 章节 ${i / 10 + 1}`);
      } else if (i % 7 === 0) {
        blocks.push(`- 列表项 ${i}-A\n- 列表项 ${i}-B`);
      } else if (i % 11 === 0) {
        blocks.push(`\`\`\`ts\nconst v${i} = ${i};\n\`\`\``);
      } else {
        blocks.push(`第 ${i} 段正文内容，包含 **加粗** 与 \`code_${i}\` 标记。`);
      }
    }

    let state = EditorState.create({ doc: parseMarkdownToDoc(blocks.join('\n\n')) });
    const totalTopLevelBlocks = state.doc.childCount;
    expect(totalTopLevelBlocks).toBe(blockCount + 2);

    const serializer = createIncrementalSerializer();
    // 预热缓存
    expect(serializer.serialize(state.doc)).toBe(serializeDocToMarkdown(state.doc));
    const afterWarmup = serializer.getStats();
    expect(afterWarmup.misses).toBe(totalTopLevelBlocks);
    expect(afterWarmup.hits).toBe(0);

    // 连续编辑 10 次不同的段落块
    const editCount = 10;
    const startMs = performance.now();
    for (let step = 0; step < editCount; step++) {
      const targetIndex = 3 + step * 5;
      let pos = 0;
      for (let i = 0; i < targetIndex; i++) {
        pos += state.doc.child(i).nodeSize;
      }
      const child = state.doc.child(targetIndex);
      const textInsertPos = pos + 1 + child.content.size;
      state = state.apply(state.tr.insertText(` [edit-${step}]`, textInsertPos));

      const incremental = serializer.serialize(state.doc);
      expect(incremental).toContain(`[edit-${step}]`);
    }
    const elapsedMs = performance.now() - startMs;

    // 最终结果与全量序列化逐字一致
    expect(serializer.serialize(state.doc)).toBe(serializeDocToMarkdown(state.doc));

    // 断言命中率：10 次编辑 + 1 次最终校验，每次最多 1 个 miss，命中率远超 95%
    const finalStats = serializer.getStats();
    const incrementalHits = finalStats.hits - afterWarmup.hits;
    const incrementalMisses = finalStats.misses - afterWarmup.misses;
    expect(incrementalMisses).toBe(editCount);
    expect(incrementalHits).toBe(
      editCount * (totalTopLevelBlocks - 1) + totalTopLevelBlocks,
    );

    const hitRate = incrementalHits / (incrementalHits + incrementalMisses);
    expect(hitRate).toBeGreaterThan(0.99);
    // 10 次增量序列化总耗时应明显低于全量阈值（宽松上限防止 CI 抖动）
    expect(elapsedMs).toBeLessThan(2000);
  });
});
