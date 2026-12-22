export interface MessageCatalog {
  // Search bar
  'search.findPlaceholder': string;
  'search.replacePlaceholder': string;
  'search.toggleReplace': string;
  'search.matchCase': string;
  'search.useRegex': string;
  'search.prevMatch': string;
  'search.nextMatch': string;
  'search.close': string;
  'search.replace': string;
  'search.replaceAll': string;
  'search.noResults': string;

  // Context menu
  'menu.bold': string;
  'menu.italic': string;
  'menu.inlineCode': string;
  'menu.strikethrough': string;
  'menu.insertRowAbove': string;
  'menu.insertRowBelow': string;
  'menu.insertColLeft': string;
  'menu.insertColRight': string;
  'menu.deleteRow': string;
  'menu.deleteCol': string;
  'menu.deleteTable': string;
  'menu.copyAsMarkdown': string;
  'menu.findAndReplace': string;
  'menu.switchToSource': string;

  // Slash commands
  'slash.image.label': string;
  'slash.image.desc': string;
  'slash.table.label': string;
  'slash.table.desc': string;
  'slash.code.label': string;
  'slash.code.desc': string;
  'slash.h1.label': string;
  'slash.h1.desc': string;
  'slash.h2.label': string;
  'slash.h2.desc': string;
  'slash.h3.label': string;
  'slash.h3.desc': string;
  'slash.todo.label': string;
  'slash.todo.desc': string;
  'slash.bullet.label': string;
  'slash.bullet.desc': string;
  'slash.ordered.label': string;
  'slash.ordered.desc': string;
  'slash.quote.label': string;
  'slash.quote.desc': string;
  'slash.divider.label': string;
  'slash.divider.desc': string;

  // Code block & language picker
  'code.languageAria': string;
  'code.copy': string;
  'code.copied': string;
  'code.delete': string;
  'code.deleteTitle': string;
  'code.filterLanguage': string;
  'code.noLanguageMatch': string;

  // Link hover card & image bubble
  'link.open': string;
  'link.openTitle': string;
  'link.edit': string;
  'link.unlink': string;
  'link.save': string;
  'image.srcPlaceholder': string;
  'image.altPlaceholder': string;
  'image.apply': string;
  'image.delete': string;

  // Table floating controls
  'table.addRowBefore': string;
  'table.addRowAfter': string;
  'table.deleteRow': string;
  'table.addColBefore': string;
  'table.addColAfter': string;
  'table.deleteCol': string;
  'table.alignLeft': string;
  'table.alignCenter': string;
  'table.alignRight': string;
  'table.deleteTable': string;

  // Folding
  'fold.expand': string;
  'fold.collapse': string;

  // Host dialogs & notifications
  'host.insertImage': string;
  'host.exportPngSaveLabel': string;
  'host.exportedPng': string;
  'host.openImage': string;
  'host.exportPngNeedEditor': string;
  'host.exportPngFailed': string;
  'host.savePngFailed': string;
  'host.exportPngPickScale': string;
  'host.exportPngDefaultTag': string;
  'host.exportPngCustomScale': string;
  'host.exportPngCustomPrompt': string;
  'host.exportPngInvalidScale': string;

  // Status bar word count
  'status.wordsMixed': string;
  'status.wordsSplit': string;
  'status.charsNoSpaces': string;
  'status.charsWithSpaces': string;
  'status.tooltipTitle': string;
  'status.tooltipMixed': string;
  'status.tooltipCjk': string;
  'status.tooltipLatin': string;
  'status.tooltipCharsNoSpaces': string;
  'status.tooltipCharsWithSpaces': string;
  'status.tooltipReadingTime': string;
  'status.tooltipClickHint': string;
}

export type MessageKey = keyof MessageCatalog;
export type MessageBundle = MessageCatalog;
export type PartialMessageBundle = Partial<MessageCatalog>;
