import * as path from 'node:path';
import * as vscode from 'vscode';
import { t } from '../shared/i18n';
import {
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_EDITOR_CONFIG,
  type CursorBlinking,
  type CursorConfig,
  type CursorSmoothCaretAnimation,
  type CursorStyle,
  type CustomColorOverrides,
  type EditorConfig,
  type HostToWebMessage,
  type OutlineHeadingPayload,
  type ThemeMode,
  type WebToHostMessage,
} from '../shared/protocol';
import type { WordCountStats } from '../shared/wordCount';
import type { SurfaceOutlineProvider } from './outlineView';
import { promptExportPngScale, saveExportedPng } from './exportHandler';
import { pickImageAsset } from './assetPicker';
import type { WordCountStatusBar } from './wordCountStatusBar';
import { buildWebviewHtml } from './webviewHtml';

interface PanelSession {
  panel: vscode.WebviewPanel;
  document: vscode.TextDocument;
  headings: OutlineHeadingPayload[];
  stats: WordCountStats | null;
}

const VALID_THEME_MODES = new Set<ThemeMode>(['follow-vscode', 'light', 'dark', 'custom']);
const VALID_CURSOR_STYLES = new Set<CursorStyle>([
  'line',
  'block',
  'underline',
  'line-thin',
  'block-outline',
  'underline-thin',
]);
const VALID_CURSOR_BLINKING = new Set<CursorBlinking>(['blink', 'smooth', 'phase', 'expand', 'solid']);
const VALID_CURSOR_SMOOTH = new Set<CursorSmoothCaretAnimation>(['off', 'explicit', 'on']);

function readCursorConfig(editorCfg: vscode.WorkspaceConfiguration): CursorConfig {
  const rawWidth = editorCfg.get<number>('cursorWidth', DEFAULT_CURSOR_CONFIG.width);
  const rawStyle = editorCfg.get<string>('cursorStyle', DEFAULT_CURSOR_CONFIG.style);
  const rawBlinking = editorCfg.get<string>('cursorBlinking', DEFAULT_CURSOR_CONFIG.blinking);
  const rawSmooth = editorCfg.get<string>(
    'cursorSmoothCaretAnimation',
    DEFAULT_CURSOR_CONFIG.smoothCaretAnimation,
  );

  return {
    width: typeof rawWidth === 'number' && Number.isFinite(rawWidth) && rawWidth >= 0 ? rawWidth : 0,
    style: VALID_CURSOR_STYLES.has(rawStyle as CursorStyle)
      ? (rawStyle as CursorStyle)
      : DEFAULT_CURSOR_CONFIG.style,
    blinking: VALID_CURSOR_BLINKING.has(rawBlinking as CursorBlinking)
      ? (rawBlinking as CursorBlinking)
      : DEFAULT_CURSOR_CONFIG.blinking,
    smoothCaretAnimation: VALID_CURSOR_SMOOTH.has(rawSmooth as CursorSmoothCaretAnimation)
      ? (rawSmooth as CursorSmoothCaretAnimation)
      : DEFAULT_CURSOR_CONFIG.smoothCaretAnimation,
  };
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/bmp': '.bmp',
  'image/avif': '.avif',
};

function readEditorConfig(): EditorConfig {
  const cfg = vscode.workspace.getConfiguration('surfaceMarkdown');

  const rawThemeMode = cfg.get<string>('themeMode', DEFAULT_EDITOR_CONFIG.themeMode);
  const themeMode: ThemeMode = VALID_THEME_MODES.has(rawThemeMode as ThemeMode)
    ? (rawThemeMode as ThemeMode)
    : DEFAULT_EDITOR_CONFIG.themeMode;

  const rawCustomColors = cfg.get<Record<string, unknown>>('customColors', {});
  const customColors: CustomColorOverrides = {};
  if (typeof rawCustomColors?.background === 'string' && rawCustomColors.background.trim()) {
    customColors.background = rawCustomColors.background.trim();
  }
  if (typeof rawCustomColors?.foreground === 'string' && rawCustomColors.foreground.trim()) {
    customColors.foreground = rawCustomColors.foreground.trim();
  }
  if (typeof rawCustomColors?.accent === 'string' && rawCustomColors.accent.trim()) {
    customColors.accent = rawCustomColors.accent.trim();
  }

  const fontFamily = cfg.get<string>('fontFamily', DEFAULT_EDITOR_CONFIG.fontFamily);
  const fontSize = cfg.get<number>('fontSize', DEFAULT_EDITOR_CONFIG.fontSize);
  const maxWidth = cfg.get<number>('maxWidth', DEFAULT_EDITOR_CONFIG.maxWidth);
  const imageDir = cfg.get<string>('imageDir', DEFAULT_EDITOR_CONFIG.imageDir);
  const editorCfg = vscode.workspace.getConfiguration('editor');
  const vscodeEditorFontSize = editorCfg.get<number>('fontSize', 14);
  const resolvedFontSize =
    typeof fontSize === 'number' && Number.isFinite(fontSize) && fontSize > 0
      ? fontSize
      : typeof vscodeEditorFontSize === 'number' && Number.isFinite(vscodeEditorFontSize) && vscodeEditorFontSize > 0
        ? vscodeEditorFontSize
        : 14;

  return {
    themeMode,
    customColors,
    fontFamily: typeof fontFamily === 'string' ? fontFamily : DEFAULT_EDITOR_CONFIG.fontFamily,
    fontSize: resolvedFontSize,
    maxWidth: typeof maxWidth === 'number' && Number.isFinite(maxWidth) && maxWidth >= 0
      ? maxWidth
      : DEFAULT_EDITOR_CONFIG.maxWidth,
    imageDir: typeof imageDir === 'string' && imageDir.trim()
      ? imageDir.trim()
      : DEFAULT_EDITOR_CONFIG.imageDir,
    cursor: readCursorConfig(editorCfg),
    locale: vscode.env.language || 'en',
  };
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function buildLocalResourceRoots(extensionUri: vscode.Uri, documentUri: vscode.Uri): vscode.Uri[] {
  const roots: vscode.Uri[] = [extensionUri, vscode.Uri.joinPath(documentUri, '..')];
  const folders = vscode.workspace.workspaceFolders ?? [];
  for (const folder of folders) {
    roots.push(folder.uri);
  }

  const seen = new Set<string>();
  return roots.filter((uri) => {
    const key = uri.toString();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function sanitizeImageFileName(rawFileName: string, mimeType: string): string {
  const base = path.basename(rawFileName || '').trim();
  const extFromName = path.extname(base);
  const stemFromName = extFromName ? base.slice(0, -extFromName.length) : base;
  const cleanStem = stemFromName.replace(/[^a-zA-Z0-9._-]/g, '_') || `image-${Date.now()}`;
  const cleanExt = extFromName.replace(/[^a-zA-Z0-9.]/g, '') || MIME_TO_EXT[mimeType] || '.png';
  return `${cleanStem}${cleanExt}`;
}

async function fileExists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

async function allocateUniqueFileName(dirUri: vscode.Uri, desiredName: string): Promise<string> {
  if (!(await fileExists(vscode.Uri.joinPath(dirUri, desiredName)))) {
    return desiredName;
  }
  const ext = path.extname(desiredName);
  const stem = ext ? desiredName.slice(0, -ext.length) : desiredName;
  const stamp = Date.now();
  let candidate = `${stem}-${stamp}${ext}`;
  let counter = 1;
  while (await fileExists(vscode.Uri.joinPath(dirUri, candidate))) {
    candidate = `${stem}-${stamp}-${counter}${ext}`;
    counter += 1;
  }
  return candidate;
}

export class SurfaceMarkdownEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = 'surfaceMarkdown.editor';

  private readonly sessions = new Map<vscode.WebviewPanel, PanelSession>();
  private activePanel: vscode.WebviewPanel | undefined;
  private lastActivePanel: vscode.WebviewPanel | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly outlineProvider?: SurfaceOutlineProvider,
    private readonly wordCountStatusBar?: WordCountStatusBar,
  ) {}

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    const webview = webviewPanel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: buildLocalResourceRoots(this.extensionUri, document.uri),
    };

    const session: PanelSession = { panel: webviewPanel, document, headings: [], stats: null };
    this.sessions.set(webviewPanel, session);
    if (webviewPanel.active) {
      this.activePanel = webviewPanel;
      this.lastActivePanel = webviewPanel;
      void vscode.commands.executeCommand('setContext', 'surfaceMarkdown.hasOutline', true);
    }

    let rev = 0;
    let lastAppliedMarkdown: string | null = document.getText();
    let isApplyingEdit = false;

    const postMessage = (message: HostToWebMessage): void => {
      void webview.postMessage(message);
    };

    const renderHtml = (): void => {
      webview.html = buildWebviewHtml(webview, this.extensionUri, readEditorConfig());
    };

    renderHtml();

    const disposables: vscode.Disposable[] = [];
    let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;

    const clearAutoSaveTimer = (): void => {
      if (autoSaveTimer !== null) {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = null;
      }
    };

    const scheduleAutoSave = (): void => {
      const filesCfg = vscode.workspace.getConfiguration('files');
      const mode = filesCfg.get<string>('autoSave', 'off');
      if (mode !== 'afterDelay') {
        return;
      }
      const delay = Math.max(0, filesCfg.get<number>('autoSaveDelay', 1000));
      clearAutoSaveTimer();
      autoSaveTimer = setTimeout(() => {
        autoSaveTimer = null;
        if (document.isDirty) {
          void document.save();
        }
      }, delay);
    };

    disposables.push(
      webviewPanel.onDidChangeViewState((event) => {
        if (event.webviewPanel.active) {
          this.activePanel = event.webviewPanel;
          this.lastActivePanel = event.webviewPanel;
          this.outlineProvider?.setHeadings(session.headings);
          if (session.stats) {
            this.wordCountStatusBar?.update(session.stats);
          }
          void vscode.commands.executeCommand('setContext', 'surfaceMarkdown.hasOutline', true);
        } else {
          if (this.activePanel === event.webviewPanel) {
            this.activePanel = undefined;
            this.wordCountStatusBar?.hide();
            // Keep outline visible while user clicks into the Explorer sidebar;
            // only hide if another non-surface tab becomes active or all panels close.
          }
          const mode = vscode.workspace.getConfiguration('files').get<string>('autoSave', 'off');
          if ((mode === 'onFocusChange' || mode === 'onWindowChange') && document.isDirty) {
            clearAutoSaveTimer();
            void document.save();
          }
        }
      }),
    );

    disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('surfaceMarkdown') ||
          event.affectsConfiguration('editor.fontSize') ||
          event.affectsConfiguration('editor.fontFamily') ||
          event.affectsConfiguration('editor.cursorWidth') ||
          event.affectsConfiguration('editor.cursorStyle') ||
          event.affectsConfiguration('editor.cursorBlinking') ||
          event.affectsConfiguration('editor.cursorSmoothCaretAnimation')
        ) {
          postMessage({
            type: 'config:update',
            config: readEditorConfig(),
          });
        }
      }),
    );

    disposables.push(
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.toString() !== document.uri.toString()) {
          return;
        }
        if (event.contentChanges.length === 0) {
          return;
        }
        const latestMarkdown = event.document.getText();
        if (isApplyingEdit || latestMarkdown === lastAppliedMarkdown) {
          return;
        }
        lastAppliedMarkdown = latestMarkdown;
        rev += 1;
        postMessage({
          type: 'doc:externalUpdate',
          markdown: latestMarkdown,
          rev,
        });
      }),
    );

    disposables.push(
      vscode.workspace.onDidSaveTextDocument((savedDocument) => {
        if (savedDocument.uri.toString() !== document.uri.toString()) {
          return;
        }
        postMessage({
          type: 'doc:saved',
          rev,
        });
      }),
    );

    disposables.push(
      webview.onDidReceiveMessage(async (rawMessage: unknown) => {
        if (!rawMessage || typeof rawMessage !== 'object' || !('type' in rawMessage)) {
          return;
        }
        const message = rawMessage as WebToHostMessage;

        switch (message.type) {
          case 'webview:ready': {
            const markdown = document.getText();
            lastAppliedMarkdown = markdown;
            postMessage({
              type: 'doc:init',
              markdown,
              rev,
              config: readEditorConfig(),
              fileName: path.basename(document.fileName),
            });
            break;
          }

          case 'doc:edit': {
            const currentText = document.getText();
            if (message.markdown === currentText) {
              lastAppliedMarkdown = message.markdown;
              rev = Math.max(rev, message.rev);
              break;
            }

            lastAppliedMarkdown = message.markdown;
            rev = Math.max(rev + 1, message.rev);

            const fullRange = new vscode.Range(
              document.positionAt(0),
              document.positionAt(currentText.length),
            );
            const edit = new vscode.WorkspaceEdit();
            edit.replace(document.uri, fullRange, message.markdown);

            isApplyingEdit = true;
            try {
              await vscode.workspace.applyEdit(edit);
            } finally {
              isApplyingEdit = false;
            }
            scheduleAutoSave();
            break;
          }

          case 'asset:resolve': {
            const resolved = this.resolveAssetUri(webview, document.uri, message.src);
            postMessage({
              type: 'asset:resolved',
              requestId: message.requestId,
              src: message.src,
              webviewUri: resolved,
            });
            break;
          }

          case 'asset:save': {
            try {
              const saved = await this.saveAsset(
                webview,
                document.uri,
                message.fileName,
                message.mimeType,
                message.base64Data,
              );
              postMessage({
                type: 'asset:saved',
                requestId: message.requestId,
                relativePath: saved.relativePath,
                webviewUri: saved.webviewUri,
              });
            } catch (error) {
              postMessage({
                type: 'asset:saved',
                requestId: message.requestId,
                relativePath: null,
                webviewUri: null,
                error: error instanceof Error ? error.message : String(error),
              });
            }
            break;
          }

          case 'asset:pick': {
            const picked = await pickImageAsset(webview, document.uri);
            postMessage({
              type: 'asset:picked',
              requestId: message.requestId,
              relativePath: picked.relativePath,
              webviewUri: picked.webviewUri,
            });
            break;
          }

          case 'link:open': {
            await this.openLink(document.uri, message.href);
            break;
          }

          case 'view:switchSource': {
            await vscode.commands.executeCommand('vscode.openWith', document.uri, 'default');
            break;
          }

          case 'view:reload': {
            renderHtml();
            break;
          }

          case 'outline:update': {
            session.headings = message.headings;
            if (this.activePanel === webviewPanel || webviewPanel.active) {
              this.outlineProvider?.setHeadings(message.headings);
              void vscode.commands.executeCommand('setContext', 'surfaceMarkdown.hasOutline', true);
            }
            break;
          }

          case 'stats:update': {
            session.stats = message.stats;
            if (this.activePanel === webviewPanel || webviewPanel.active) {
              this.wordCountStatusBar?.update(message.stats);
            }
            break;
          }

          case 'export:pngResult': {
            if (message.error || !message.base64Data) {
              void vscode.window.showErrorMessage(
                t('host.exportPngFailed', { error: message.error ?? 'empty image data' }),
              );
              break;
            }
            try {
              await saveExportedPng(document.uri, message.base64Data, message.suggestedName);
            } catch (error) {
              void vscode.window.showErrorMessage(
                t('host.savePngFailed', {
                  error: error instanceof Error ? error.message : String(error),
                }),
              );
            }
            break;
          }
        }
      }),
    );

    webviewPanel.onDidDispose(() => {
      clearAutoSaveTimer();
      this.sessions.delete(webviewPanel);
      if (this.activePanel === webviewPanel) {
        this.activePanel = undefined;
        this.outlineProvider?.clear();
        this.wordCountStatusBar?.hide();
      }
      if (this.lastActivePanel === webviewPanel) {
        this.lastActivePanel = undefined;
      }
      if (this.sessions.size === 0) {
        void vscode.commands.executeCommand('setContext', 'surfaceMarkdown.hasOutline', false);
      }
      for (const disposable of disposables) {
        disposable.dispose();
      }
    });
  }

  public revealOutlineHeading(pos: number): void {
    const session = this.getActiveSession();
    if (!session) {
      return;
    }
    void session.panel.webview.postMessage({
      type: 'outline:reveal',
      pos,
    } satisfies HostToWebMessage);
  }

  public async requestExportPng(): Promise<void> {
    const session = this.getActiveSession();
    if (!session) {
      void vscode.window.showWarningMessage(t('host.exportPngNeedEditor'));
      return;
    }
    const scale = await promptExportPngScale();
    if (scale === null) {
      return;
    }
    void session.panel.webview.postMessage({
      type: 'export:png',
      scale,
    } satisfies HostToWebMessage);
  }

  public openSearch(withReplace: boolean): void {
    const session = this.getActiveSession();
    if (!session) {
      return;
    }
    void session.panel.webview.postMessage({
      type: 'search:open',
      withReplace,
    } satisfies HostToWebMessage);
  }

  public async pastePlainText(): Promise<void> {
    const session = this.getActiveSession();
    if (!session) {
      return;
    }
    const text = await vscode.env.clipboard.readText();
    void session.panel.webview.postMessage({
      type: 'clipboard:pastePlain',
      text,
    } satisfies HostToWebMessage);
  }
  public reloadActiveWebview(): void {
    const session = this.getActiveSession();
    if (!session) {
      return;
    }
    session.panel.webview.html = buildWebviewHtml(
      session.panel.webview,
      this.extensionUri,
      readEditorConfig(),
    );
  }

  public async switchActiveToSource(): Promise<void> {
    const session = this.getActiveSession();
    if (!session) {
      return;
    }
    await vscode.commands.executeCommand('vscode.openWith', session.document.uri, 'default');
  }

  private getActiveSession(): PanelSession | undefined {
    if (this.activePanel) {
      const active = this.sessions.get(this.activePanel);
      if (active) {
        return active;
      }
    }
    for (const session of this.sessions.values()) {
      if (session.panel.active) {
        this.activePanel = session.panel;
        return session;
      }
    }
    if (this.lastActivePanel) {
      const recent = this.sessions.get(this.lastActivePanel);
      if (recent) {
        return recent;
      }
    }
    return undefined;
  }

  private resolveAssetUri(
    webview: vscode.Webview,
    documentUri: vscode.Uri,
    rawSrc: string,
  ): string | null {
    const trimmed = rawSrc.trim();
    if (!trimmed) {
      return null;
    }
    if (/^(https?:|data:|blob:)/i.test(trimmed)) {
      return trimmed;
    }

    const withoutQuery = trimmed.split(/[?#]/, 1)[0];
    const decoded = safeDecodeURIComponent(withoutQuery);
    if (!decoded) {
      return null;
    }

    const docDirUri = vscode.Uri.joinPath(documentUri, '..');
    const targetUri = path.isAbsolute(decoded)
      ? vscode.Uri.file(decoded)
      : vscode.Uri.joinPath(docDirUri, decoded);

    return webview.asWebviewUri(targetUri).toString();
  }

  private async saveAsset(
    webview: vscode.Webview,
    documentUri: vscode.Uri,
    rawFileName: string,
    mimeType: string,
    base64Data: string,
  ): Promise<{ relativePath: string; webviewUri: string }> {
    const config = readEditorConfig();
    const imageDir = config.imageDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || 'images';
    const docDirUri = vscode.Uri.joinPath(documentUri, '..');
    const targetDirUri = vscode.Uri.joinPath(docDirUri, imageDir);

    await vscode.workspace.fs.createDirectory(targetDirUri);

    const sanitizedName = sanitizeImageFileName(rawFileName, mimeType);
    const uniqueName = await allocateUniqueFileName(targetDirUri, sanitizedName);
    const targetFileUri = vscode.Uri.joinPath(targetDirUri, uniqueName);

    const payload = base64Data.includes(',') ? base64Data.slice(base64Data.indexOf(',') + 1) : base64Data;
    const bytes = Buffer.from(payload, 'base64');
    await vscode.workspace.fs.writeFile(targetFileUri, bytes);

    const relativePath = path.posix.join(imageDir, uniqueName);
    const webviewUri = webview.asWebviewUri(targetFileUri).toString();
    return { relativePath, webviewUri };
  }

  private async openLink(documentUri: vscode.Uri, rawHref: string): Promise<void> {
    const href = rawHref.trim();
    if (!href || href.startsWith('#')) {
      return;
    }

    if (/^(https?:|mailto:)/i.test(href)) {
      await vscode.env.openExternal(vscode.Uri.parse(href));
      return;
    }

    const withoutQuery = href.split(/[?#]/, 1)[0];
    const decoded = safeDecodeURIComponent(withoutQuery);
    if (!decoded) {
      return;
    }

    const docDirUri = vscode.Uri.joinPath(documentUri, '..');
    const targetUri = path.isAbsolute(decoded)
      ? vscode.Uri.file(decoded)
      : vscode.Uri.joinPath(docDirUri, decoded);

    await vscode.commands.executeCommand('vscode.open', targetUri);
  }
}
