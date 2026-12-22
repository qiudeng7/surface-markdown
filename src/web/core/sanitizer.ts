import DOMPurify from 'dompurify';

const ALLOWED_SCHEMES = new Set(['http:', 'https:', 'mailto:']);
const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/;
const CONTROL_AND_SPACE_RE = /[\u0000-\u001F\u007F\s]+/g;

const FORBID_TAGS = ['script', 'iframe', 'object', 'embed', 'form', 'style'];
const FORBID_ATTR = [
  'onerror',
  'onload',
  'onclick',
  'ondblclick',
  'onmousedown',
  'onmouseup',
  'onmouseover',
  'onmousemove',
  'onmouseout',
  'onfocus',
  'onblur',
  'onkeydown',
  'onkeyup',
  'onkeypress',
  'onsubmit',
  'oninput',
  'onchange',
];

export function sanitizeHtml(html: string): string {
  if (!html) {
    return '';
  }
  return DOMPurify.sanitize(html, {
    FORBID_TAGS,
    FORBID_ATTR,
  });
}

export function isSafeHref(href: string): boolean {
  if (typeof href !== 'string') {
    return false;
  }
  const trimmed = href.trim();
  if (!trimmed) {
    return false;
  }

  // Strip ASCII control characters and whitespace before scheme inspection
  // to block obfuscated protocols such as "java\tscript:" or " javascript:".
  const normalized = trimmed.replace(CONTROL_AND_SPACE_RE, '');
  if (!normalized) {
    return false;
  }

  if (
    normalized.startsWith('#') ||
    normalized.startsWith('/') ||
    normalized.startsWith('./') ||
    normalized.startsWith('../') ||
    normalized.startsWith('?')
  ) {
    // Reject protocol-relative URLs like "//evil.com" only? Keep "/" relative paths safe,
    // while checking scheme only when no path delimiter precedes ":".
    if (normalized.startsWith('//')) {
      return false;
    }
    return true;
  }

  const firstSlash = normalized.search(/[/?#]/);
  const head = firstSlash === -1 ? normalized : normalized.slice(0, firstSlash);
  const schemeMatch = SCHEME_PREFIX_RE.exec(head);

  if (!schemeMatch) {
    // Relative path without explicit leading "./" (e.g. "docs/guide.md")
    return true;
  }

  const scheme = schemeMatch[1].toLowerCase();
  return ALLOWED_SCHEMES.has(scheme);
}

export function sanitizeHref(href: string): string {
  return isSafeHref(href) ? href.trim() : '';
}
