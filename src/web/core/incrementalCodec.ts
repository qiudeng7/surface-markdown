import type { Node as ProseMirrorNode } from 'prosemirror-model';
import { serializeDocToMarkdown } from './codec';
import { markdownSchema } from './schema';

export interface IncrementalSerializerStats {
  readonly hits: number;
  readonly misses: number;
}

function serializeSingleTopLevelBlock(block: ProseMirrorNode): string {
  const children =
    block.type === markdownSchema.nodes.frontmatter
      ? [block, markdownSchema.nodes.paragraph.create()]
      : [block];
  const singleBlockDoc = markdownSchema.nodes.doc.create(null, children);
  return serializeDocToMarkdown(singleBlockDoc);
}

export class IncrementalMarkdownSerializer {
  private readonly cache = new WeakMap<ProseMirrorNode, string>();
  private hits = 0;
  private misses = 0;

  serialize(doc: ProseMirrorNode): string {
    if (
      doc.childCount === 1 &&
      doc.firstChild?.type === markdownSchema.nodes.paragraph &&
      doc.firstChild.content.size === 0
    ) {
      return '';
    }

    const parts: string[] = [];

    for (let i = 0; i < doc.childCount; i++) {
      const child = doc.child(i);

      if (
        doc.childCount === 2 &&
        i === 1 &&
        doc.firstChild?.type === markdownSchema.nodes.frontmatter &&
        child.type === markdownSchema.nodes.paragraph &&
        child.content.size === 0
      ) {
        continue;
      }

      const cached = this.cache.get(child);
      if (cached !== undefined) {
        this.hits += 1;
        parts.push(cached);
        continue;
      }

      this.misses += 1;
      const serialized = serializeSingleTopLevelBlock(child);
      this.cache.set(child, serialized);
      parts.push(serialized);
    }

    return parts.join('\n\n');
  }

  getStats(): IncrementalSerializerStats {
    return {
      hits: this.hits,
      misses: this.misses,
    };
  }
}

export function createIncrementalSerializer(): IncrementalMarkdownSerializer {
  return new IncrementalMarkdownSerializer();
}
