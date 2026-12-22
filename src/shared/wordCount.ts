export interface WordCountStats {
  /** Chinese / CJK characters (Han, Hiragana, Katakana, Hangul) */
  cjkChars: number;
  /** Latin / alphanumeric words (e.g. "Firecracker", "K8s", "2026") */
  latinWords: number;
  /** Standard mixed word count: cjkChars + latinWords (Word / Typora convention) */
  mixedWords: number;
  /** Non-whitespace characters including punctuation */
  charsNoSpaces: number;
  /** Total characters including spaces (excluding line breaks) */
  charsWithSpaces: number;
  /** Estimated reading time in minutes */
  readingMinutes: number;
}

const CJK_CHAR_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LATIN_WORD_RE = /[A-Za-z0-9]+(?:['’_-][A-Za-z0-9]+)*/g;
const WHITESPACE_RE = /\s/g;
const NEWLINE_RE = /[\r\n]/g;

export function countDocumentWords(text: string): WordCountStats {
  if (!text) {
    return {
      cjkChars: 0,
      latinWords: 0,
      mixedWords: 0,
      charsNoSpaces: 0,
      charsWithSpaces: 0,
      readingMinutes: 0,
    };
  }

  const cjkMatches = text.match(CJK_CHAR_RE);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;

  // Strip CJK chars before matching Latin/alphanumeric words so adjacent runs don't interfere
  const nonCjk = text.replace(CJK_CHAR_RE, ' ');
  const latinMatches = nonCjk.match(LATIN_WORD_RE);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const mixedWords = cjkChars + latinWords;
  const charsNoSpaces = text.replace(WHITESPACE_RE, '').length;
  const charsWithSpaces = text.replace(NEWLINE_RE, '').length;

  const rawMinutes = cjkChars / 400 + latinWords / 200;
  const readingMinutes = mixedWords > 0 ? Math.max(1, Math.ceil(rawMinutes)) : 0;

  return {
    cjkChars,
    latinWords,
    mixedWords,
    charsNoSpaces,
    charsWithSpaces,
    readingMinutes,
  };
}
