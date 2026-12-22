import * as path from 'node:path';
import * as vscode from 'vscode';
import { t } from '../shared/i18n';

export async function saveExportedPng(
  documentUri: vscode.Uri,
  base64Data: string,
  suggestedName?: string,
): Promise<void> {
  const dirUri = vscode.Uri.joinPath(documentUri, '..');
  const stem = path.basename(documentUri.fsPath, path.extname(documentUri.fsPath)) || 'document';
  const defaultFileName = suggestedName?.trim() || `${stem}.png`;
  const defaultUri = vscode.Uri.joinPath(dirUri, defaultFileName);

  const targetUri = await vscode.window.showSaveDialog({
    defaultUri,
    filters: {
      'PNG Images': ['png'],
    },
    saveLabel: t('host.exportPngSaveLabel'),
  });

  if (!targetUri) {
    return;
  }

  const buffer = Buffer.from(base64Data, 'base64');
  await vscode.workspace.fs.writeFile(targetUri, buffer);

  const openLabel = t('host.openImage');
  const action = await vscode.window.showInformationMessage(
    t('host.exportedPng', { file: path.basename(targetUri.fsPath) }),
    openLabel,
  );
  if (action === openLabel) {
    await vscode.commands.executeCommand('vscode.open', targetUri);
  }
}
