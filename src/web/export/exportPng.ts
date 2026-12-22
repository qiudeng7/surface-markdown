import { toPng } from 'html-to-image';

const EXCLUDED_SELECTORS = [
  '.sm-fold-toggle',
  '.sm-search-bar',
  '.sm-table-controls',
  '.sm-inline-bubble',
  '.sm-link-hover-card',
  '.sm-context-menu',
  '.sm-code-lang-popover',
  '.sm-code-copy-btn',
  '.sm-code-delete-btn',
  '.sm-custom-caret',
  '.sm-slash-menu',
];

const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function shouldIncludeNode(node: HTMLElement): boolean {
  if (!(node instanceof HTMLElement)) {
    return true;
  }
  if (node instanceof HTMLImageElement && (!node.complete || node.naturalWidth === 0)) {
    return false;
  }
  for (const selector of EXCLUDED_SELECTORS) {
    if (node.matches?.(selector)) {
      return false;
    }
  }
  return true;
}

function resolveBackgroundColor(): string {
  if (typeof document === 'undefined') {
    return '#ffffff';
  }
  const bodyBg = getComputedStyle(document.body).backgroundColor;
  if (bodyBg && bodyBg !== 'rgba(0, 0, 0, 0)' && bodyBg !== 'transparent') {
    return bodyBg;
  }
  return document.body.classList.contains('vscode-light') ? '#ffffff' : '#1e1e1e';
}

export interface ExportPngOptions {
  pixelRatio?: number;
  padding?: number;
}

export async function exportEditorToPngBase64(
  editorElement: HTMLElement,
  options: ExportPngOptions = {},
): Promise<string> {
  const pixelRatio = options.pixelRatio ?? Math.max(2, window.devicePixelRatio || 2);
  const padding = options.padding ?? 36;
  const backgroundColor = resolveBackgroundColor();

  const rect = editorElement.getBoundingClientRect();
  const width = Math.ceil(rect.width + padding * 2);
  const height = Math.ceil(editorElement.scrollHeight + padding * 2);

  const dataUrl = await toPng(editorElement, {
    pixelRatio,
    backgroundColor,
    width,
    height,
    cacheBust: false,
    skipFonts: true,
    imagePlaceholder: TRANSPARENT_PIXEL,
    filter: shouldIncludeNode,
    style: {
      margin: '0',
      padding: `${padding}px`,
      boxSizing: 'border-box',
      width: `${width}px`,
      maxWidth: 'none',
      backgroundColor,
    },
  });

  const commaIdx = dataUrl.indexOf(',');
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}
