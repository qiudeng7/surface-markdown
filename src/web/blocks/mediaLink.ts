import type { Node as PMNode } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import type { NodeView, NodeViewConstructor } from 'prosemirror-view';

function isDirectAssetUrl(src: string): boolean {
  return /^(?:https?:|data:|blob:)/i.test(src.trim());
}

function isUnsafeLinkHref(href: string): boolean {
  return /^\s*(?:javascript|vbscript):/i.test(href);
}

class ImageNodeView implements NodeView {
  public readonly dom: HTMLSpanElement;
  private node: PMNode;
  private readonly resolveAsset: (src: string) => Promise<string | null>;
  private readonly img: HTMLImageElement;
  private readonly fallbackEl: HTMLSpanElement;
  private requestToken = 0;

  constructor(node: PMNode, resolveAsset: (src: string) => Promise<string | null>) {
    this.node = node;
    this.resolveAsset = resolveAsset;

    this.dom = document.createElement('span');
    this.dom.className = 'sm-image-wrapper';

    this.img = document.createElement('img');
    this.img.className = 'sm-image';
    this.img.addEventListener('error', this.handleError);
    this.img.addEventListener('load', this.handleLoad);

    this.fallbackEl = document.createElement('span');
    this.fallbackEl.className = 'sm-image-fallback';
    this.fallbackEl.style.display = 'none';

    this.dom.appendChild(this.img);
    this.dom.appendChild(this.fallbackEl);

    this.applyAttributes(node);
    void this.loadSource(String(node.attrs.src || ''));
  }

  public update(node: PMNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }

    const prevSrc = String(this.node.attrs.src || '');
    const nextSrc = String(node.attrs.src || '');
    this.node = node;

    this.applyAttributes(node);

    if (prevSrc !== nextSrc) {
      void this.loadSource(nextSrc);
    }

    return true;
  }

  public ignoreMutation(): boolean {
    return true;
  }

  public destroy(): void {
    this.requestToken += 1;
    this.img.removeEventListener('error', this.handleError);
    this.img.removeEventListener('load', this.handleLoad);
  }

  private applyAttributes(node: PMNode): void {
    const alt = String(node.attrs.alt || '');
    const title = node.attrs.title ? String(node.attrs.title) : '';
    const src = String(node.attrs.src || '');

    this.img.alt = alt;
    if (title) {
      this.img.title = title;
    } else {
      this.img.removeAttribute('title');
    }
    this.dom.dataset.src = src;
    this.updateFallbackText(alt, src);
  }

  private updateFallbackText(alt: string, src: string): void {
    const parts: string[] = [];
    if (alt) {
      parts.push(alt);
    }
    if (src) {
      parts.push(`(${src})`);
    }
    this.fallbackEl.textContent = parts.length > 0 ? `Image unavailable: ${parts.join(' ')}` : 'Image unavailable';
  }

  private showFallback(): void {
    this.img.style.display = 'none';
    this.fallbackEl.style.display = '';
    this.dom.classList.add('is-broken');
  }

  private showImage(): void {
    this.img.style.display = '';
    this.fallbackEl.style.display = 'none';
    this.dom.classList.remove('is-broken');
  }

  private async loadSource(rawSrc: string): Promise<void> {
    const token = ++this.requestToken;
    const trimmed = rawSrc.trim();

    if (!trimmed) {
      this.showFallback();
      return;
    }

    if (isDirectAssetUrl(trimmed)) {
      this.showImage();
      this.img.src = trimmed;
      return;
    }

    try {
      const resolved = await this.resolveAsset(trimmed);
      if (token !== this.requestToken) {
        return;
      }
      if (!resolved) {
        this.showFallback();
        return;
      }
      this.showImage();
      this.img.src = resolved;
    } catch {
      if (token !== this.requestToken) {
        return;
      }
      this.showFallback();
    }
  }

  private readonly handleError = (): void => {
    this.showFallback();
  };

  private readonly handleLoad = (): void => {
    this.showImage();
  };
}

export function createImageNodeView(
  resolveAsset: (src: string) => Promise<string | null>,
): NodeViewConstructor {
  return (node) => new ImageNodeView(node, resolveAsset);
}

export function createLinkClickPlugin(onOpenLink: (href: string) => void): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        click(_view, event) {
          const target = event.target as HTMLElement | null;
          const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
          if (!anchor) {
            return false;
          }

          event.preventDefault();
          event.stopPropagation();

          if (!event.ctrlKey && !event.metaKey) {
            return true;
          }

          const href = anchor.getAttribute('href')?.trim() || '';
          if (!href || isUnsafeLinkHref(href)) {
            return true;
          }

          onOpenLink(href);
          return true;
        },
      },
    },
  });
}
