import { describe, expect, it } from 'vitest';
import { isSafeHref, sanitizeHref, sanitizeHtml } from '../src/web/core/sanitizer';

describe('sanitizer', () => {
  describe('sanitizeHtml', () => {
    it('过滤 script、iframe 与事件属性等危险 XSS 内容', () => {
      const dirty =
        '<p onclick="alert(1)">安全文本</p><script>alert("xss")</script><iframe src="https://evil.test"></iframe><img src="x" onerror="alert(2)" />';
      const clean = sanitizeHtml(dirty);

      expect(clean).toContain('安全文本');
      expect(clean).not.toContain('<script');
      expect(clean).not.toContain('<iframe');
      expect(clean).not.toContain('onclick');
      expect(clean).not.toContain('onerror');
    });

    it('保留合法富文本标签与属性', () => {
      const html = '<p><strong>粗体</strong> 与 <a href="https://example.com">链接</a></p>';
      const clean = sanitizeHtml(html);

      expect(clean).toContain('<strong>粗体</strong>');
      expect(clean).toContain('href="https://example.com"');
    });
  });

  describe('isSafeHref & sanitizeHref', () => {
    it('拒绝 javascript、vbscript、data:text/html 及空白混淆协议', () => {
      const unsafeUrls = [
        'javascript:alert(1)',
        'JAVASCRIPT:alert(1)',
        '  java\tscript:alert(1)',
        'vbscript:msgbox(1)',
        'data:text/html,<script>alert(1)</script>',
        '',
        '   ',
      ];

      for (const url of unsafeUrls) {
        expect(isSafeHref(url), `应拒绝 ${JSON.stringify(url)}`).toBe(false);
        expect(sanitizeHref(url)).toBe('');
      }
    });

    it('放行 http、https、mailto、相对路径与页内锚点', () => {
      const safeUrls = [
        'https://example.com/path?a=1#top',
        'http://localhost:3000/docs',
        'mailto:user@example.com',
        './images/demo.png',
        '../README.md',
        'docs/architecture.md',
        '/abs/path.md',
        '#section-1',
      ];

      for (const url of safeUrls) {
        expect(isSafeHref(url), `应放行 ${url}`).toBe(true);
        expect(sanitizeHref(url)).toBe(url);
      }
    });
  });
});
