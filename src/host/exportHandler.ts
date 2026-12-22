import * as path from 'node:path';
import * as vscode from 'vscode';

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
    saveLabel: 'Export PNG',
  });

  if (!targetUri) {
    return;
  }

  const buffer = Buffer.from(base64Data, 'base64');
  await vscode.workspace.fs.writeFile(targetUri, buffer);

  const action = await vscode.window.showInformationMessage(
    `Exported PNG to ${path.basename(targetUri.fsPath)}`,
    'Open Image',
  );
  if (action === 'Open Image') {
    await vscode.commands.executeCommand('vscode.open', targetUri);
  }
}
