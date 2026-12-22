import * as vscode from 'vscode';
import { setLocale } from '../shared/i18n';
import { SurfaceMarkdownEditorProvider } from './editorProvider';
import { SurfaceOutlineProvider } from './outlineView';
import { WordCountStatusBar } from './wordCountStatusBar';

export function activate(context: vscode.ExtensionContext): void {
  setLocale(vscode.env.language);
  const outlineProvider = new SurfaceOutlineProvider();
  const wordCountStatusBar = new WordCountStatusBar();
  context.subscriptions.push(wordCountStatusBar);
  const provider = new SurfaceMarkdownEditorProvider(
    context.extensionUri,
    outlineProvider,
    wordCountStatusBar,
  );

  try {
    context.subscriptions.push(
      vscode.window.createTreeView('surfaceMarkdown.outline', {
        treeDataProvider: outlineProvider,
        showCollapseAll: true,
      }),
    );
  } catch {
    // Gracefully degrade if the host manifest cache has not refreshed yet
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.revealOutlineHeading', (pos: number) => {
      if (typeof pos === 'number') {
        provider.revealOutlineHeading(pos);
      }
    }),
  );

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      SurfaceMarkdownEditorProvider.viewType,
      provider,
      {
        webviewOptions: {
          retainContextWhenHidden: true,
        },
      },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.openWithSurface', async (uri?: vscode.Uri) => {
      const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (!targetUri) {
        return;
      }
      await vscode.commands.executeCommand(
        'vscode.openWith',
        targetUri,
        SurfaceMarkdownEditorProvider.viewType,
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.openWithSource', async (uri?: vscode.Uri) => {
      if (uri) {
        await vscode.commands.executeCommand('vscode.openWith', uri, 'default');
        return;
      }
      await provider.switchActiveToSource();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.reloadWebview', () => {
      provider.reloadActiveWebview();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.exportPng', async () => {
      await provider.requestExportPng();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.find', () => {
      provider.openSearch(false);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.replace', () => {
      provider.openSearch(true);
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.pastePlainText', async () => {
      await provider.pastePlainText();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('surfaceMarkdown.cycleWordCountMode', () => {
      wordCountStatusBar.cycleMode();
    }),
  );
}

export function deactivate(): void {}
