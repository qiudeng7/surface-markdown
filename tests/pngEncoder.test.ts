import { describe, expect, it } from 'vitest';
import { encodeRgbaStripsToPngBytes, uint8ArrayToBase64 } from '../src/web/export/pngEncoder';

describe('pngEncoder 分条流式 PNG 编码', () => {
  it('将多条 RGBA 图像带正确拼装为合法 PNG 文件并保留精确尺寸', async () => {
    const width = 4;
    const strip1 = new Uint8ClampedArray(width * 2 * 4).fill(255);
    const strip2 = new Uint8ClampedArray(width * 3 * 4).fill(128);

    const png = await encodeRgbaStripsToPngBytes(width, 5, [strip1, strip2]);

    // PNG 魔数签名: 89 50 4E 47 0D 0A 1A 0A
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);

    // IHDR 宽 = 4, 高 = 5
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    const ihdrType = String.fromCharCode(...png.subarray(12, 16));
    expect(ihdrType).toBe('IHDR');
    expect(view.getUint32(16, false)).toBe(4);
    expect(view.getUint32(20, false)).toBe(5);

    // 尾部为 IEND
    const iendType = String.fromCharCode(...png.subarray(png.length - 8, png.length - 4));
    expect(iendType).toBe('IEND');

    const b64 = uint8ArrayToBase64(png);
    expect(b64.startsWith('iVBORw0KGgo')).toBe(true);
  });
});
