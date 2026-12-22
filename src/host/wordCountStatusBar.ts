import * as vscode from 'vscode';
import { t } from '../shared/i18n';
import type { WordCountStats } from '../shared/wordCount';

type StatusDisplayMode = 'mixed' | 'split' | 'charsNoSpaces' | 'charsWithSpaces';

const DISPLAY_MODES: readonly StatusDisplayMode[] = [
  'mixed',
  'split',
  'charsNoSpaces',
  'charsWithSpaces',
];

function fmt(n: number): string {
  return n.toLocaleString();
}

export class WordCountStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private modeIndex = 0;
  private lastStats: WordCountStats | null = null;
  private visible = false;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.item.command = 'surfaceMarkdown.cycleWordCountMode';
    this.item.hide();
  }

  public update(stats: WordCountStats): void {
    this.lastStats = stats;
    this.visible = true;
    this.render();
    this.item.show();
  }

  public hide(): void {
    this.visible = false;
    this.item.hide();
  }

  public cycleMode(): void {
    this.modeIndex = (this.modeIndex + 1) % DISPLAY_MODES.length;
    if (this.visible && this.lastStats) {
      this.render();
    }
  }

  public dispose(): void {
    this.item.dispose();
  }

  private render(): void {
    const stats = this.lastStats;
    if (!stats) {
      return;
    }

    const mode = DISPLAY_MODES[this.modeIndex];
    switch (mode) {
      case 'mixed':
        this.item.text = t('status.wordsMixed', { count: fmt(stats.mixedWords) });
        break;
      case 'split':
        this.item.text = t('status.wordsSplit', {
          cjk: fmt(stats.cjkChars),
          en: fmt(stats.latinWords),
        });
        break;
      case 'charsNoSpaces':
        this.item.text = t('status.charsNoSpaces', { count: fmt(stats.charsNoSpaces) });
        break;
      case 'charsWithSpaces':
        this.item.text = t('status.charsWithSpaces', { count: fmt(stats.charsWithSpaces) });
        break;
    }

    const md = new vscode.MarkdownString();
    md.appendMarkdown(`**${t('status.tooltipTitle')}**\n\n`);
    md.appendMarkdown(`- ${t('status.tooltipMixed', { count: fmt(stats.mixedWords) })}\n`);
    md.appendMarkdown(`- ${t('status.tooltipCjk', { count: fmt(stats.cjkChars) })}\n`);
    md.appendMarkdown(`- ${t('status.tooltipLatin', { count: fmt(stats.latinWords) })}\n`);
    md.appendMarkdown(`- ${t('status.tooltipCharsNoSpaces', { count: fmt(stats.charsNoSpaces) })}\n`);
    md.appendMarkdown(`- ${t('status.tooltipCharsWithSpaces', { count: fmt(stats.charsWithSpaces) })}\n`);
    if (stats.readingMinutes > 0) {
      md.appendMarkdown(`- ${t('status.tooltipReadingTime', { minutes: stats.readingMinutes })}\n`);
    }
    md.appendMarkdown(`\n*${t('status.tooltipClickHint')}*`);
    this.item.tooltip = md;
  }
}
