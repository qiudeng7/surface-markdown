import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as vscode from 'vscode';
import type { EditorConfig } from '../shared/protocol';

function getAssetVersion(assetUri: vscode.Uri): string {
  try {
    const stat = fs.statSync(assetUri.fsPath);
    return String(Math.floor(stat.mtimeMs));
  } catch {
    return String(Date.now());
  }
}

function createNonce(): string {
  return randomBytes(16).toString('base64');
}

export function buildWebviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  config: EditorConfig,
): string {
  const scriptDiskUri = vscode.Uri.joinPath(extensionUri, 'dist', 'web', 'main.js');
  const styleDiskUri = vscode.Uri.joinPath(extensionUri, 'dist', 'web', 'main.css');

  const scriptUri = `${webview.asWebviewUri(scriptDiskUri).toString()}?v=${getAssetVersion(scriptDiskUri)}`;
  const styleUri = `${webview.asWebviewUri(styleDiskUri).toString()}?v=${getAssetVersion(styleDiskUri)}`;
  const nonce = createNonce();

  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource} https: data: blob:`,
    `connect-src ${webview.cspSource} https: data: blob:`,
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src ${webview.cspSource} 'nonce-${nonce}'`,
    `font-src ${webview.cspSource} data:`,
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="${config.locale || 'en'}" data-theme-mode="${config.themeMode}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <title>Surface Markdown</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: var(--vscode-editor-background);
      color: var(--vscode-editor-foreground);
    }
  </style>
  <link rel="stylesheet" href="${styleUri}" />
</head>
<body>
  <div id="app"></div>
  <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}
