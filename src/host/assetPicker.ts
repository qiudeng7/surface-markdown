import * as path from 'node:path';
import * as vscode from 'vscode';
import { t } from '../shared/i18n';

export interface PickedAssetResult {
  relativePath: string | null;
  webviewUri: string | null;
}

export async function pickImageAsset(
  webview: vscode.Webview,
  documentUri: vscode.Uri,
): Promise<PickedAssetResult> {
  const defaultDir = vscode.Uri.joinPath(documentUri, '..');
  const selected = await vscode.window.showOpenDialog({
    defaultUri: defaultDir,
    canSelectMany: false,
    openLabel: t('host.insertImage'),
    filters: {
      Images: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'],
    },
  });

  const fileUri = selected?.[0];
  if (!fileUri) {
    return { relativePath: null, webviewUri: null };
  }

  const docDir = path.dirname(documentUri.fsPath);
  const rawRelative = path.relative(docDir, fileUri.fsPath);
  const relativePath = rawRelative.split(path.sep).join('/');

  return {
    relativePath,
    webviewUri: webview.asWebviewUri(fileUri).toString(),
  };
}
