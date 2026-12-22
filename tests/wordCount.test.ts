import { describe, expect, it } from 'vitest';
import { countDocumentWords } from '../src/shared/wordCount';

describe('countDocumentWords 多口径中英文字数统计', () => {
  it('空文本全项为 0', () => {
    expect(countDocumentWords('')).toEqual({
      cjkChars: 0,
      latinWords: 0,
      mixedWords: 0,
      charsNoSpaces: 0,
      charsWithSpaces: 0,
      readingMinutes: 0,
    });
  });

  it('正确统计中英混排、标点、数字与空格', () => {
    const text = '我们用 Firecracker 和 K8s 做了 2026 版沙箱。';
    const stats = countDocumentWords(text);

    // 汉字：我们用(3) + 和(1) + 做了(2) + 版沙箱(3) = 9
    expect(stats.cjkChars).toBe(9);
    // 英文/数字词：Firecracker, K8s, 2026 = 3
    expect(stats.latinWords).toBe(3);
    // 中英混排字数 = 9 + 3 = 12
    expect(stats.mixedWords).toBe(12);
    // 不含空格字符数 = 9 + 11 + 3 + 4 + 1(。) = 28
    expect(stats.charsNoSpaces).toBe(28);
    expect(stats.charsWithSpaces).toBe(text.length);
    expect(stats.readingMinutes).toBe(1);
  });

  it('纯英文按词统计且保留连字符与撇号词', () => {
    const stats = countDocumentWords("It's a high-performance microVM.");
    expect(stats.cjkChars).toBe(0);
    expect(stats.latinWords).toBe(4);
    expect(stats.mixedWords).toBe(4);
  });
});
