import { toSvg } from 'html-to-image';
import { encodeRgbaStripsToPngBytes, uint8ArrayToBase64 } from './pngEncoder';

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

const SINGLE_CANVAS_MAX_DIM = 16384;
const STRIP_HEIGHT_PX = 4096;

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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be loaded'));
    img.src = src;
  });
}

async function rasterizeSvgToPngBase64(
  svgDataUrl: string,
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
  backgroundColor: string,
): Promise<string> {
  const img = await loadImage(svgDataUrl);
  const targetWidth = Math.max(1, Math.round(cssWidth * pixelRatio));
  const targetHeight = Math.max(1, Math.round(cssHeight * pixelRatio));

  // Fast path for normal-sized exports within safe single-canvas bounds
  if (targetWidth <= SINGLE_CANVAS_MAX_DIM && targetHeight <= SINGLE_CANVAS_MAX_DIM) {
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const dataUrl = canvas.toDataURL('image/png');
    const commaIdx = dataUrl.indexOf(',');
    return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  }

  // Tiled strip path for ultra-tall or ultra-high-DPI documents (bypasses 16384/32767 canvas cap)
  const stripCanvas = document.createElement('canvas');
  stripCanvas.width = targetWidth;
  stripCanvas.height = Math.min(STRIP_HEIGHT_PX, targetHeight);
  const ctx = stripCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  async function* renderStrips(): AsyncGenerator<Uint8ClampedArray> {
    for (let y = 0; y < targetHeight; y += STRIP_HEIGHT_PX) {
      const bandHeight = Math.min(STRIP_HEIGHT_PX, targetHeight - y);
      if (stripCanvas.height !== bandHeight) {
        stripCanvas.height = bandHeight;
      }
      ctx!.fillStyle = backgroundColor;
      ctx!.fillRect(0, 0, targetWidth, bandHeight);
      ctx!.drawImage(img, 0, -y, targetWidth, targetHeight);
      const imageData = ctx!.getImageData(0, 0, targetWidth, bandHeight);
      yield imageData.data;
    }
  }

  const pngBytes = await encodeRgbaStripsToPngBytes(targetWidth, targetHeight, renderStrips());
  return uint8ArrayToBase64(pngBytes);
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

  editorElement.classList.add('sm-exporting-png');
  try {
    // Re-measure after applying export layout (wrapped code lines, no bottom blank tail)
    const rect = editorElement.getBoundingClientRect();
    const width = Math.ceil(rect.width + padding * 2);
    const height = Math.ceil(editorElement.scrollHeight + padding * 2);

    const svgDataUrl = await toSvg(editorElement, {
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

    return await rasterizeSvgToPngBase64(svgDataUrl, width, height, pixelRatio, backgroundColor);
  } finally {
    editorElement.classList.remove('sm-exporting-png');
  }
}
