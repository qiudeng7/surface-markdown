import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { DEFAULT_CURSOR_CONFIG, type CursorConfig } from '../../shared/protocol';

// Core VSCode editing keybindings & actions (all main-thread, zero Web Workers)
import 'monaco-editor/esm/vs/editor/contrib/linesOperations/browser/linesOperations';
import 'monaco-editor/esm/vs/editor/contrib/multicursor/browser/multicursor';
import 'monaco-editor/esm/vs/editor/contrib/comment/browser/comment';
import 'monaco-editor/esm/vs/editor/contrib/bracketMatching/browser/bracketMatching';
import 'monaco-editor/esm/vs/editor/contrib/smartSelect/browser/smartSelect';
import 'monaco-editor/esm/vs/editor/contrib/wordOperations/browser/wordOperations';

if (typeof document !== 'undefined' && typeof document.queryCommandSupported === 'function') {
  void import('monaco-editor/esm/vs/editor/contrib/clipboard/browser/clipboard');
}

import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution';
import 'monaco-editor/esm/vs/basic-languages/csharp/csharp.contribution';
import 'monaco-editor/esm/vs/basic-languages/css/css.contribution';
import 'monaco-editor/esm/vs/basic-languages/dockerfile/dockerfile.contribution';
import 'monaco-editor/esm/vs/basic-languages/go/go.contribution';
import 'monaco-editor/esm/vs/basic-languages/graphql/graphql.contribution';
import 'monaco-editor/esm/vs/basic-languages/html/html.contribution';
import 'monaco-editor/esm/vs/basic-languages/ini/ini.contribution';
import 'monaco-editor/esm/vs/basic-languages/java/java.contribution';
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution';
import 'monaco-editor/esm/vs/basic-languages/kotlin/kotlin.contribution';
import 'monaco-editor/esm/vs/basic-languages/lua/lua.contribution';
import 'monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution';
import 'monaco-editor/esm/vs/basic-languages/php/php.contribution';
import 'monaco-editor/esm/vs/basic-languages/powershell/powershell.contribution';
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution';
import 'monaco-editor/esm/vs/basic-languages/ruby/ruby.contribution';
import 'monaco-editor/esm/vs/basic-languages/rust/rust.contribution';
import 'monaco-editor/esm/vs/basic-languages/scss/scss.contribution';
import 'monaco-editor/esm/vs/basic-languages/shell/shell.contribution';
import 'monaco-editor/esm/vs/basic-languages/sql/sql.contribution';
import 'monaco-editor/esm/vs/basic-languages/swift/swift.contribution';
import 'monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution';
import 'monaco-editor/esm/vs/basic-languages/xml/xml.contribution';
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution';

const globalScope = globalThis as typeof globalThis & {
  MonacoEnvironment?: monaco.Environment;
};

if (!globalScope.MonacoEnvironment) {
  globalScope.MonacoEnvironment = {
    getWorker: () =>
      ({
        postMessage() {},
        terminate() {},
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as Worker,
  };
}

let jsonLanguageRegistered = false;

function ensureLightweightJsonLanguage(): void {
  if (jsonLanguageRegistered) {
    return;
  }
  jsonLanguageRegistered = true;
  try {
    const existing = monaco.languages.getLanguages().some((item) => item.id === 'json');
    if (!existing) {
      monaco.languages.register({ id: 'json' });
      monaco.languages.setMonarchTokensProvider('json', {
        tokenizer: {
          root: [
            [/[{}[\],:]/, 'delimiter'],
            [/"(?:[^"\\]|\\.)*"(?=\s*:)/, 'string.key.json'],
            [/"(?:[^"\\]|\\.)*"/, 'string.value.json'],
            [/-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, 'number'],
            [/\b(?:true|false|null)\b/, 'keyword'],
            [/\s+/, 'white'],
          ],
        },
      });
    }
  } catch {
    // Fallback safely in non-browser test environments
  }
}

export const SUPPORTED_LANGUAGES: readonly string[] = [
  'plaintext',
  'typescript',
  'javascript',
  'json',
  'html',
  'css',
  'scss',
  'markdown',
  'python',
  'rust',
  'go',
  'cpp',
  'csharp',
  'java',
  'shell',
  'yaml',
  'sql',
  'dockerfile',
  'xml',
  'ini',
  'ruby',
  'php',
  'kotlin',
  'swift',
  'lua',
  'graphql',
  'powershell',
] as const;

const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  text: 'plaintext',
  txt: 'plaintext',
  plain: 'plaintext',
  plaintext: 'plaintext',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  typescript: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  javascript: 'javascript',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  vue: 'html',
  svelte: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  md: 'markdown',
  markdown: 'markdown',
  mdx: 'markdown',
  py: 'python',
  py3: 'python',
  python: 'python',
  rs: 'rust',
  rust: 'rust',
  go: 'go',
  golang: 'go',
  c: 'cpp',
  h: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  cpp: 'cpp',
  'c++': 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  csharp: 'csharp',
  java: 'java',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  shell: 'shell',
  shellscript: 'shell',
  console: 'shell',
  yml: 'yaml',
  yaml: 'yaml',
  sql: 'sql',
  mysql: 'sql',
  pgsql: 'sql',
  postgresql: 'sql',
  sqlite: 'sql',
  docker: 'dockerfile',
  dockerfile: 'dockerfile',
  xml: 'xml',
  svg: 'xml',
  ini: 'ini',
  toml: 'ini',
  conf: 'ini',
  cfg: 'ini',
  env: 'ini',
  dotenv: 'ini',
  properties: 'ini',
  rb: 'ruby',
  ruby: 'ruby',
  php: 'php',
  kt: 'kotlin',
  kts: 'kotlin',
  kotlin: 'kotlin',
  swift: 'swift',
  lua: 'lua',
  gql: 'graphql',
  graphql: 'graphql',
  ps1: 'powershell',
  pwsh: 'powershell',
  powershell: 'powershell',
};

export function normalizeMonacoLanguage(lang: string): string {
  const normalized = lang.trim().toLowerCase();
  if (!normalized) {
    return 'plaintext';
  }
  return LANGUAGE_ALIASES[normalized] ?? 'plaintext';
}

export interface MonacoAttachOptions {
  code: string;
  language: string;
  onChange: (code: string) => void;
  onBlur?: () => void;
  onExitUp?: () => void;
  onExitDown?: () => void;
  onDeleteEmpty?: () => void;
}

const SURFACE_THEME_NAME = 'surface-vscode';
const MIN_EDITOR_HEIGHT = 36;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toHexColor(raw: string): string | null {
  const value = raw.trim();
  if (!value) {
    return null;
  }
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) {
    return value;
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(value);
  if (!rgbMatch) {
    return null;
  }
  const r = Math.min(255, Math.max(0, Number(rgbMatch[1]))).toString(16).padStart(2, '0');
  const g = Math.min(255, Math.max(0, Number(rgbMatch[2]))).toString(16).padStart(2, '0');
  const b = Math.min(255, Math.max(0, Number(rgbMatch[3]))).toString(16).padStart(2, '0');
  if (rgbMatch[4] !== undefined) {
    const a = Math.round(Math.min(1, Math.max(0, Number(rgbMatch[4]))) * 255)
      .toString(16)
      .padStart(2, '0');
    return `#${r}${g}${b}${a}`;
  }
  return `#${r}${g}${b}`;
}

export class MonacoCodePool {
  private editor: monaco.editor.IStandaloneCodeEditor | null = null;
  private hostEl: HTMLElement | null = null;
  private currentTarget: HTMLElement | null = null;
  private currentOpts: MonacoAttachOptions | null = null;
  private cursorConfig: CursorConfig = { ...DEFAULT_CURSOR_CONFIG };
  private suppressChange = false;
  private isSwitchingTarget = false;
  private disposables: monaco.IDisposable[] = [];

  constructor() {
    ensureLightweightJsonLanguage();
  }

  public updateCursorConfig(cursor: CursorConfig): void {
    this.cursorConfig = { ...DEFAULT_CURSOR_CONFIG, ...cursor };
    if (this.editor) {
      this.editor.updateOptions(this.buildMonacoCursorOptions());
    }
  }

  private buildMonacoCursorOptions(): monaco.editor.IEditorOptions {
    const opts: monaco.editor.IEditorOptions = {
      cursorStyle: this.cursorConfig.style,
      cursorBlinking: this.cursorConfig.blinking,
      cursorSmoothCaretAnimation: this.cursorConfig.smoothCaretAnimation,
    };
    if (this.cursorConfig.width > 0) {
      opts.cursorWidth = this.cursorConfig.width;
    }
    return opts;
  }
  public refreshTheme(): void {
    if (typeof document === 'undefined' || !document.body) {
      return;
    }
    const styles = getComputedStyle(document.body);
    const rootStyles = getComputedStyle(document.documentElement);
    const themeMode = document.documentElement.getAttribute('data-theme-mode');
    const isLight =
      themeMode === 'light' ||
      (themeMode !== 'dark' &&
        (document.body.classList.contains('vscode-light') ||
          document.body.classList.contains('vscode-high-contrast-light')));
    const base: monaco.editor.BuiltinTheme = isLight ? 'vs' : 'vs-dark';

    const colors: Record<string, string> = {};
    const pickColor = (vars: string[]): string | null => {
      for (const name of vars) {
        const parsed =
          toHexColor(rootStyles.getPropertyValue(name)) || toHexColor(styles.getPropertyValue(name));
        if (parsed) {
          return parsed;
        }
      }
      return null;
    };

    const bg = pickColor(['--sm-code-bg', '--vscode-textCodeBlock-background', '--vscode-editor-background']);
    const fg = pickColor(['--sm-fg', '--vscode-editor-foreground']);
    const sel = pickColor(['--sm-selection', '--vscode-editor-selectionBackground']);
    const cursor = pickColor(['--vscode-editorCursor-foreground', '--sm-accent']);
    if (bg) colors['editor.background'] = bg;
    if (fg) colors['editor.foreground'] = fg;
    if (sel) colors['editor.selectionBackground'] = sel;
    if (cursor) colors['editorCursor.foreground'] = cursor;

    try {
      monaco.editor.defineTheme(SURFACE_THEME_NAME, {
        base,
        inherit: true,
        rules: [],
        colors,
      });
      monaco.editor.setTheme(SURFACE_THEME_NAME);
    } catch {
      // Ignore in environments without full Monaco theme support (e.g. jsdom)
    }

    if (this.editor) {
      const metrics = this.readTypographyMetrics();
      this.editor.updateOptions(metrics);
      this.syncHeight();
    }
  }

  public async colorize(code: string, language: string): Promise<string> {
    if (!code) {
      return '';
    }
    const langId = normalizeMonacoLanguage(language);
    try {
      if (typeof monaco.editor.colorize === 'function') {
        const html = await monaco.editor.colorize(code, langId, {});
        if (html) {
          return html;
        }
      }
    } catch {
      // Fall back to escaped plain text in jsdom or unsupported environments
    }
    return escapeHtml(code);
  }

  public attach(targetEl: HTMLElement, opts: MonacoAttachOptions): void {
    if (this.currentTarget && this.currentTarget !== targetEl) {
      const prevOpts = this.currentOpts;
      this.isSwitchingTarget = true;
      this.detach();
      this.isSwitchingTarget = false;
      prevOpts?.onBlur?.();
    }

    const editor = this.ensureEditor();
    if (!this.hostEl) {
      return;
    }

    this.currentTarget = targetEl;
    this.currentOpts = opts;

    if (this.hostEl.parentElement !== targetEl) {
      targetEl.appendChild(this.hostEl);
    }

    const model = editor.getModel();
    const langId = normalizeMonacoLanguage(opts.language);

    this.suppressChange = true;
    try {
      if (model) {
        if (model.getValue() !== opts.code) {
          model.setValue(opts.code);
        }
        monaco.editor.setModelLanguage(model, langId);
      } else {
        editor.setValue(opts.code);
      }
    } finally {
      this.suppressChange = false;
    }

    this.syncHeight();
    editor.layout();
    editor.focus();
  }

  public detach(targetEl?: HTMLElement): void {
    if (targetEl && this.currentTarget !== targetEl) {
      return;
    }
    if (this.hostEl?.parentElement) {
      this.hostEl.parentElement.removeChild(this.hostEl);
    }
    this.currentTarget = null;
    this.currentOpts = null;
  }

  public updateLanguage(language: string, targetEl?: HTMLElement): void {
    if (targetEl && this.currentTarget !== targetEl) {
      return;
    }
    const model = this.editor?.getModel();
    if (model) {
      monaco.editor.setModelLanguage(model, normalizeMonacoLanguage(language));
    }
  }

  public updateCode(code: string, targetEl?: HTMLElement): void {
    if (targetEl && this.currentTarget !== targetEl) {
      return;
    }
    const model = this.editor?.getModel();
    if (!model || model.getValue() === code) {
      return;
    }
    this.suppressChange = true;
    try {
      model.setValue(code);
    } finally {
      this.suppressChange = false;
    }
    this.syncHeight();
  }

  public isAttachedTo(targetEl: HTMLElement): boolean {
    return this.currentTarget === targetEl;
  }

  public dispose(): void {
    this.detach();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables = [];
    this.editor?.dispose();
    this.editor = null;
    this.hostEl = null;
  }

  private ensureEditor(): monaco.editor.IStandaloneCodeEditor {
    if (this.editor && this.hostEl) {
      return this.editor;
    }

    this.refreshTheme();

    const hostEl = document.createElement('div');
    hostEl.className = 'sm-monaco-host';
    hostEl.style.width = '100%';
    hostEl.style.minHeight = `${MIN_EDITOR_HEIGHT}px`;
    this.hostEl = hostEl;

    const editor = monaco.editor.create(hostEl, {
      value: '',
      language: 'plaintext',
      theme: SURFACE_THEME_NAME,
      ...this.readTypographyMetrics(),
      ...this.buildMonacoCursorOptions(),
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      scrollbar: {
        vertical: 'hidden',
        horizontal: 'auto',
        handleMouseWheel: false,
      },
      lineNumbers: 'off',
      glyphMargin: false,
      folding: false,
      lineDecorationsWidth: 16,
      lineNumbersMinChars: 0,
      renderLineHighlight: 'none',
      automaticLayout: true,
      padding: { top: 12, bottom: 12 },
      tabSize: 2,
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
    });

    this.disposables.push(
      editor.onDidContentSizeChange(() => {
        this.syncHeight();
      }),
      editor.onDidChangeModelContent(() => {
        if (this.suppressChange || !this.currentOpts) {
          return;
        }
        this.currentOpts.onChange(editor.getValue());
      }),
      editor.onDidBlurEditorWidget(() => {
        if (this.isSwitchingTarget || !this.currentOpts) {
          return;
        }
        const opts = this.currentOpts;
        opts.onBlur?.();
      }),
      editor.onKeyDown((e) => {
        const opts = this.currentOpts;
        if (!opts) {
          return;
        }
        if (e.keyCode === monaco.KeyCode.Escape) {
          e.preventDefault();
          e.stopPropagation();
          opts.onBlur?.();
          return;
        }
        if (
          e.keyCode === monaco.KeyCode.Backspace &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          !e.shiftKey &&
          editor.getValue() === ''
        ) {
          e.preventDefault();
          e.stopPropagation();
          opts.onDeleteEmpty?.();
          return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) {
          return;
        }
        const selection = editor.getSelection();
        const model = editor.getModel();
        if (!selection || !model || !selection.isEmpty()) {
          return;
        }
        if (e.keyCode === monaco.KeyCode.UpArrow && selection.positionLineNumber === 1) {
          e.preventDefault();
          e.stopPropagation();
          opts.onExitUp?.();
        } else if (
          e.keyCode === monaco.KeyCode.DownArrow &&
          selection.positionLineNumber === model.getLineCount()
        ) {
          e.preventDefault();
          e.stopPropagation();
          opts.onExitDown?.();
        }
      }),
    );

    this.editor = editor;
    return editor;
  }

  private syncHeight(): void {
    if (!this.editor || !this.hostEl) {
      return;
    }
    const nextHeight = `${Math.max(MIN_EDITOR_HEIGHT, this.editor.getContentHeight())}px`;
    if (this.hostEl.style.height !== nextHeight) {
      this.hostEl.style.height = nextHeight;
      this.editor.layout();
    }
  }

  private readTypographyMetrics(): { fontFamily: string; fontSize: number; lineHeight: number } {
    if (typeof document === 'undefined') {
      return { fontFamily: 'monospace', fontSize: 13, lineHeight: 20 };
    }
    const rootStyles = getComputedStyle(document.documentElement);
    const fontFamily =
      rootStyles.getPropertyValue('--sm-mono-family').trim() ||
      'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const rawFontSize =
      parseFloat(rootStyles.getPropertyValue('--sm-code-font-size')) ||
      parseFloat(rootStyles.getPropertyValue('--sm-font-size')) * 0.92 ||
      13;
    const fontSize = Math.max(11, Math.round(rawFontSize));
    const lineHeight = Math.round(fontSize * 1.55);
    return { fontFamily, fontSize, lineHeight };
  }
}
