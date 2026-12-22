import * as path from 'node:path';
import * as vscode from 'vscode';
import { t } from '../shared/i18n';

const PRESET_SCALES = [1, 2, 3, 4, 6, 8];
const MAX_EXPORT_SCALE = 12;

export async function promptExportPngScale(): Promise<number | null> {
  const cfgScale = vscode.workspace
    .getConfiguration('surfaceMarkdown')
    .get<number>('exportPngScale', 2);
  const defaultScale =
    typeof cfgScale === 'number' &&
    Number.isFinite(cfgScale) &&
    cfgScale >= 0.5 &&
    cfgScale <= MAX_EXPORT_SCALE
      ? cfgScale
      : 2;

  const scales = PRESET_SCALES.includes(defaultScale)
    ? PRESET_SCALES
    : [defaultScale, ...PRESET_SCALES].sort((a, b) => a - b);

  const orderedScales = [defaultScale, ...scales.filter((s) => s !== defaultScale)];

  const items: Array<vscode.QuickPickItem & { value: number | 'custom' }> = [
    ...orderedScales.map((scale) => ({
      label: `${scale}x`,
      description: scale === defaultScale ? t('host.exportPngDefaultTag') : undefined,
      value: scale as number,
    })),
    {
      label: t('host.exportPngCustomScale'),
      value: 'custom',
    },
  ];

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: t('host.exportPngPickScale'),
  });
  if (!picked) {
    return null;
  }
  if (picked.value !== 'custom') {
    return picked.value;
  }

  const raw = await vscode.window.showInputBox({
    prompt: t('host.exportPngCustomPrompt'),
    value: String(defaultScale),
    validateInput(input) {
      const num = Number(input.trim());
      if (!Number.isFinite(num) || num < 0.5 || num > MAX_EXPORT_SCALE) {
        return t('host.exportPngInvalidScale');
      }
      return undefined;
    },
  });
  if (raw === undefined) {
    return null;
  }
  return Number(raw.trim());
}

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
