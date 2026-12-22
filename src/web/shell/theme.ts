import { DEFAULT_EDITOR_CONFIG, type EditorConfig } from '../../shared/protocol';

const LIGHT_VARS: Record<string, string> = {
  '--sm-bg': '#ffffff',
  '--sm-fg': '#1f2328',
  '--sm-muted-fg': '#59636e',
  '--sm-accent': '#0969da',
  '--sm-border': '#d1d9e0',
  '--sm-surface': '#f6f8fa',
  '--sm-code-bg': '#f6f8fa',
  '--sm-quote-border': '#d0d7de',
  '--sm-selection': 'rgba(9, 105, 218, 0.2)',
  '--sm-toolbar-bg': 'rgba(255, 255, 255, 0.88)',
  '--sm-toolbar-hover': 'rgba(208, 215, 222, 0.35)',
  '--sm-error-bg': '#ffebe9',
  '--sm-error-fg': '#cf222e',
};

const DARK_VARS: Record<string, string> = {
  '--sm-bg': '#1e1e1e',
  '--sm-fg': '#d4d4d4',
  '--sm-muted-fg': '#9da5b4',
  '--sm-accent': '#4ea1ff',
  '--sm-border': '#3a3d41',
  '--sm-surface': '#252526',
  '--sm-code-bg': '#252526',
  '--sm-quote-border': '#4e5561',
  '--sm-selection': 'rgba(78, 161, 255, 0.28)',
  '--sm-toolbar-bg': 'rgba(37, 37, 38, 0.88)',
  '--sm-toolbar-hover': 'rgba(255, 255, 255, 0.08)',
  '--sm-error-bg': 'rgba(248, 81, 73, 0.14)',
  '--sm-error-fg': '#f85149',
};

const FOLLOW_VSCODE_VARS: Record<string, string> = {
  '--sm-bg': 'var(--vscode-editor-background)',
  '--sm-fg': 'var(--vscode-editor-foreground)',
  '--sm-muted-fg': 'var(--vscode-descriptionForeground, var(--vscode-editor-foreground))',
  '--sm-accent': 'var(--vscode-textLink-foreground, #3794ff)',
  '--sm-border': 'var(--vscode-panel-border, var(--vscode-widget-border, rgba(128, 128, 128, 0.3)))',
  '--sm-surface': 'var(--vscode-editorWidget-background, var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.1)))',
  '--sm-code-bg': 'var(--vscode-textCodeBlock-background, var(--vscode-editorWidget-background, rgba(128, 128, 128, 0.12)))',
  '--sm-quote-border': 'var(--vscode-textBlockQuote-border, var(--vscode-textLink-foreground, rgba(128, 128, 128, 0.5)))',
  '--sm-selection': 'var(--vscode-editor-selectionBackground, rgba(55, 148, 255, 0.28))',
  '--sm-toolbar-bg': 'var(--vscode-editorWidget-background, var(--vscode-editor-background))',
  '--sm-toolbar-hover': 'var(--vscode-toolbar-hoverBackground, rgba(128, 128, 128, 0.18))',
  '--sm-error-bg': 'var(--vscode-inputValidation-errorBackground, rgba(248, 81, 73, 0.14))',
  '--sm-error-fg': 'var(--vscode-errorForeground, #f48771)',
};

function detectVsCodeDark(): boolean {
  if (typeof document === 'undefined' || !document.body) {
    return true;
  }
  const cls = document.body.classList;
  if (cls.contains('vscode-light') || cls.contains('vscode-high-contrast-light')) {
    return false;
  }
  if (cls.contains('vscode-dark') || cls.contains('vscode-high-contrast')) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return true;
}

export class ThemeManager {
  private config: EditorConfig;
  private observer: MutationObserver | null = null;
  private readonly listeners = new Set<(isDark: boolean) => void>();
  private lastIsDark: boolean;

  constructor(initialConfig: EditorConfig = DEFAULT_EDITOR_CONFIG) {
    this.config = initialConfig;
    this.lastIsDark = this.isDark();
    this.apply(initialConfig);
    this.startObservingBody();
  }

  public apply(config: EditorConfig): void {
    this.config = config;
    const root = document.documentElement;
    root.setAttribute('data-theme-mode', config.themeMode);

    let vars: Record<string, string>;
    if (config.themeMode === 'light') {
      vars = { ...LIGHT_VARS };
    } else if (config.themeMode === 'dark') {
      vars = { ...DARK_VARS };
    } else {
      vars = { ...FOLLOW_VSCODE_VARS };
    }

    if (config.themeMode === 'custom') {
      if (config.customColors.background) {
        vars['--sm-bg'] = config.customColors.background;
      }
      if (config.customColors.foreground) {
        vars['--sm-fg'] = config.customColors.foreground;
      }
      if (config.customColors.accent) {
        vars['--sm-accent'] = config.customColors.accent;
      }
    }

    for (const [name, value] of Object.entries(vars)) {
      root.style.setProperty(name, value);
    }

    const fontFamily = config.fontFamily.trim()
      ? config.fontFamily.trim()
      : 'var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif)';
    root.style.setProperty('--sm-font-family', fontFamily);
    if (config.fontSize > 0) {
      root.style.setProperty('--sm-font-size', `${config.fontSize}px`);
      root.style.setProperty('--sm-code-font-size', `${Math.max(11, Math.round(config.fontSize * 0.92))}px`);
    } else {
      root.style.setProperty('--sm-font-size', 'var(--vscode-editor-font-size, 14px)');
      root.style.setProperty('--sm-code-font-size', 'calc(var(--vscode-editor-font-size, 14px) * 0.92)');
    }
    root.style.setProperty(
      '--sm-max-width',
      config.maxWidth > 0 ? `${config.maxWidth}px` : 'none',
    );

    this.notifyIfThemeChanged();
  }

  public isDark(): boolean {
    if (this.config.themeMode === 'light') {
      return false;
    }
    if (this.config.themeMode === 'dark') {
      return true;
    }
    return detectVsCodeDark();
  }

  public onThemeChange(callback: (isDark: boolean) => void): () => void {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  public dispose(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.listeners.clear();
  }

  private startObservingBody(): void {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined' || !document.body) {
      return;
    }
    this.observer = new MutationObserver(() => {
      this.notifyIfThemeChanged();
    });
    this.observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  private notifyIfThemeChanged(): void {
    const nextIsDark = this.isDark();
    if (nextIsDark !== this.lastIsDark) {
      this.lastIsDark = nextIsDark;
      for (const listener of [...this.listeners]) {
        listener(nextIsDark);
      }
    }
  }
}
