import * as vscode from 'vscode';
import { SurfaceMarkdownEditorProvider } from './editorProvider';

export function activate(context: vscode.ExtensionContext): void {
  const provider = new SurfaceMarkdownEditorProvider(context.extensionUri);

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
}

export function deactivate(): void {}
