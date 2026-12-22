import 'prosemirror-view/style/prosemirror.css';
import 'prosemirror-gapcursor/style/gapcursor.css';
import 'prosemirror-tables/style/tables.css';
import './shell/styles.css';
import './shell/v2-shell.css';
import './shell/customCaret.css';
import './shell/slashMenu.css';
import './blocks/v2-blocks.css';

import { Selection, TextSelection } from 'prosemirror-state';
import { setLocale } from '../shared/i18n';
import { countDocumentWords } from '../shared/wordCount';
import {
  DEFAULT_CURSOR_CONFIG,
  DEFAULT_EDITOR_CONFIG,
  type CursorConfig,
  type HostToWebMessage,
} from '../shared/protocol';
import { createAutoPairPlugin } from './behavior/autoPair';
import { attachBlankAreaSelect } from './behavior/blankAreaSelect';
import { createClipboardPlugin, insertPlainText } from './behavior/clipboard';
import { createMarkdownInputRulesPlugin } from './behavior/inputRules';
import { createVSCodeKeymapPlugin } from './behavior/keymap';
import { createWordSegmentPlugin } from './behavior/wordSegment';
import { createCodeBlockNodeView } from './blocks/codeBlockView';
import { createFoldingPlugin, type FoldingController } from './blocks/folding';
import { createInlineBubblePlugin } from './blocks/inlineBubble';
import { createLinkHoverCardPlugin } from './blocks/linkHoverCard';
import { createImageNodeView, createLinkClickPlugin } from './blocks/mediaLink';
import { MonacoCodePool } from './blocks/monacoPool';
import { createTableControlsPlugin } from './blocks/tableControls';
import { createTablePlugins } from './blocks/tableView';
import { createTaskItemNodeView } from './blocks/taskList';
import { DocumentSyncController } from './bridge/documentSync';
import { createMockHostBridge, createVsCodeHostBridge, type HostBridge } from './bridge/hostBridge';
import { ViewStateStore } from './bridge/viewState';
import { parseMarkdownToDoc } from './core/codec';
import { createEditorCore, type EditorCore } from './core/editorCore';
import { createIncrementalSerializer } from './core/incrementalCodec';
import { exportEditorToPngBase64 } from './export/exportPng';
import { createContextMenu } from './shell/contextMenu';
import { createCustomCaretPlugin, type CustomCaretHandle } from './shell/customCaret';
import { extractHeadings } from './shell/outline';
import { createSearchBar, createSearchPlugin } from './shell/searchBar';
import { createSlashMenuPlugin } from './shell/slashMenu';
import { ThemeManager } from './shell/theme';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function createBridge(): HostBridge {
  const hasVsCodeApi =
    typeof (globalThis as { acquireVsCodeApi?: unknown }).acquireVsCodeApi === 'function';
  if (hasVsCodeApi) {
    return createVsCodeHostBridge();
  }
  return createMockHostBridge('# Surface Markdown\n\nReady for browser preview.\n');
}

function bootstrap(): void {
  const app = document.getElementById('app') ?? document.body;
  app.innerHTML = '';

  const root = document.createElement('div');
  root.className = 'sm-root';

  const editorHost = document.createElement('div');
  editorHost.className = 'sm-editor';

  const bridge = createBridge();
  const themeManager = new ThemeManager(DEFAULT_EDITOR_CONFIG);
  const monacoPool = new MonacoCodePool();
  const incrementalSerializer = createIncrementalSerializer();

  root.appendChild(editorHost);
  app.appendChild(root);

  themeManager.onThemeChange(() => {
    monacoPool.refreshTheme();
  });

  let editorCore: EditorCore | null = null;
  let viewStateStore: ViewStateStore | null = null;
  let foldingController: FoldingController | null = null;
  let customCaret: CustomCaretHandle | null = null;
  let currentCursorConfig: CursorConfig = { ...DEFAULT_CURSOR_CONFIG };
  let scrollSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let currentFileName = 'document.md';

  const getView = () => editorCore?.view ?? null;
  const detachBlankAreaSelect = attachBlankAreaSelect(root, editorHost, getView);

  const syncOutlineToHost = (doc: ReturnType<typeof parseMarkdownToDoc>): void => {
    bridge.send({
      type: 'outline:update',
      headings: extractHeadings(doc),
    });
  };

  const extractBodyTextForStats = (doc: ReturnType<typeof parseMarkdownToDoc>): string => {
    const parts: string[] = [];
    doc.forEach((child) => {
      if (child.type.name === 'frontmatter') {
        return;
      }
      parts.push(child.textContent);
    });
    return parts.join('\n');
  };

  const syncStatsToHost = (doc: ReturnType<typeof parseMarkdownToDoc>): void => {
    bridge.send({
      type: 'stats:update',
      stats: countDocumentWords(extractBodyTextForStats(doc)),
    });
  };

  const revealHeadingAt = (pos: number): void => {
    const view = getView();
    if (!view) {
      return;
    }
    const maxPos = view.state.doc.content.size;
    const safePos = Math.min(Math.max(pos + 1, 0), maxPos);
    const selection = Selection.near(view.state.doc.resolve(safePos));
    view.dispatch(view.state.tr.setSelection(selection));
    view.focus();
    try {
      const domInfo = view.domAtPos(safePos);
      const rawEl =
        domInfo.node instanceof HTMLElement ? domInfo.node : domInfo.node.parentElement;
      const headingEl = rawEl?.closest('h1, h2, h3, h4, h5, h6') as HTMLElement | null;
      const targetEl = headingEl ?? rawEl;
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'instant', block: 'start' });
        targetEl.classList.remove('sm-heading-flash');
        void targetEl.offsetWidth;
        targetEl.classList.add('sm-heading-flash');
        setTimeout(() => {
          targetEl.classList.remove('sm-heading-flash');
        }, 1250);
      }
    } catch {
      // Ignore fallback scroll error
    }
  };

  const searchBar = createSearchBar(root, getView);
  const contextMenu = createContextMenu(editorHost, {
    getView,
    onSwitchSource: () => bridge.send({ type: 'view:switchSource' }),
    onOpenSearch: () => searchBar.open(false),
  });

  const persistCurrentViewState = (): void => {
    if (!viewStateStore) {
      return;
    }
    const view = getView();
    const sel = view?.state.selection;
    viewStateStore.save({
      scrollTop: window.scrollY || document.documentElement.scrollTop || 0,
      selectionAnchor: sel?.anchor,
      selectionHead: sel?.head,
      foldedIds: foldingController?.getFoldedIds(),
    });
  };

  const handleScroll = (): void => {
    if (scrollSaveTimer) {
      clearTimeout(scrollSaveTimer);
    }
    scrollSaveTimer = setTimeout(() => {
      scrollSaveTimer = null;
      persistCurrentViewState();
    }, 200);
  };
  window.addEventListener('scroll', handleScroll, { passive: true });

  const syncController = new DocumentSyncController({
    bridge,
    onExternalMarkdown: (markdown) => {
      if (!editorCore) {
        return;
      }
      const nextDoc = parseMarkdownToDoc(markdown);
      editorCore.replaceDocWithoutHistory(nextDoc);
      syncOutlineToHost(nextDoc);
      syncStatsToHost(nextDoc);
    },
    onSaved: () => {
      editorCore?.markSaved();
    },
  });

  const mountEditor = (initialMarkdown: string, fileName: string): void => {
    if (editorCore) {
      editorCore.destroy();
      editorCore = null;
    }

    viewStateStore = new ViewStateStore(fileName);
    const savedState = viewStateStore.load();

    const initialDoc = parseMarkdownToDoc(initialMarkdown);

    const folding = createFoldingPlugin({
      initialFoldedIds: savedState.foldedIds,
      onFoldChange: (foldedIds) => {
        viewStateStore?.save({ foldedIds });
      },
    });
    foldingController = folding.controller;
    customCaret = createCustomCaretPlugin(root, currentCursorConfig);

    editorCore = createEditorCore({
      mount: editorHost,
      initialDoc,
      plugins: [
        createSearchPlugin(),
        folding.plugin,
        customCaret.plugin,
        createSlashMenuPlugin(root, {
          pickImage: () => bridge.pickAsset(),
        }),
        ...createTablePlugins(),
        createTableControlsPlugin(root),
        createInlineBubblePlugin(root, {
          onOpenLink: (href) => bridge.send({ type: 'link:open', href }),
          enableLinks: false,
        }),
        createLinkHoverCardPlugin(root, {
          onOpenLink: (href) => bridge.send({ type: 'link:open', href }),
        }),
        createWordSegmentPlugin(),
        createVSCodeKeymapPlugin(),
        createAutoPairPlugin(),
        createMarkdownInputRulesPlugin(),
        createLinkClickPlugin((href) => {
          bridge.send({ type: 'link:open', href });
        }),
        createClipboardPlugin({
          onSaveImage: async (file) => {
            const base64Data = await fileToBase64(file);
            const res = await bridge.saveAsset(
              file.name || `image-${Date.now()}.png`,
              file.type || 'image/png',
              base64Data,
            );
            if (!res.relativePath) {
              return null;
            }
            return {
              relativePath: res.relativePath,
              webviewUri: res.webviewUri,
            };
          },
        }),
      ],
      nodeViews: {
        code_block: createCodeBlockNodeView(monacoPool),
        image: createImageNodeView((src) => bridge.resolveAsset(src)),
        list_item: createTaskItemNodeView(),
      },
      onDocChange: (doc) => {
        syncOutlineToHost(doc);
        syncStatsToHost(doc);
        const markdown = incrementalSerializer.serialize(doc);
        syncController.notifyLocalEdit(markdown);
      },
    });

    syncOutlineToHost(initialDoc);
    syncStatsToHost(initialDoc);

    // Restore persisted cursor & scroll position safely
    if (
      typeof savedState.selectionAnchor === 'number' &&
      typeof savedState.selectionHead === 'number'
    ) {
      const view = editorCore.view;
      const maxPos = view.state.doc.content.size;
      const anchor = Math.min(Math.max(savedState.selectionAnchor, 0), maxPos);
      const head = Math.min(Math.max(savedState.selectionHead, 0), maxPos);
      try {
        const selection =
          anchor !== head
            ? TextSelection.create(view.state.doc, anchor, head)
            : Selection.near(view.state.doc.resolve(anchor));
        view.dispatch(view.state.tr.setSelection(selection).setMeta('addToHistory', false));
      } catch {
        // Ignore stale selection positions
      }
    }
    if (typeof savedState.scrollTop === 'number' && savedState.scrollTop > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedState.scrollTop });
      });
    }
  };

  const handleHostMessage = (message: HostToWebMessage): void => {
    switch (message.type) {
      case 'doc:init':
        currentFileName = message.fileName || 'document.md';
        if (message.config.locale) {
          document.documentElement.lang = setLocale(message.config.locale);
          searchBar.refreshLabels();
        }
        currentCursorConfig = message.config.cursor ?? DEFAULT_CURSOR_CONFIG;
        themeManager.apply(message.config);
        monacoPool.refreshTheme();
        monacoPool.updateCursorConfig(currentCursorConfig);
        syncController.init(message.markdown, message.rev);
        mountEditor(message.markdown, message.fileName);
        break;
      case 'doc:externalUpdate':
        syncController.handleExternalUpdate(message.markdown, message.rev);
        break;
      case 'doc:saved':
        syncController.handleSaved(message.rev);
        break;
      case 'config:update':
        if (message.config.locale) {
          document.documentElement.lang = setLocale(message.config.locale);
          searchBar.refreshLabels();
        }
        currentCursorConfig = message.config.cursor ?? DEFAULT_CURSOR_CONFIG;
        themeManager.apply(message.config);
        monacoPool.refreshTheme();
        monacoPool.updateCursorConfig(currentCursorConfig);
        customCaret?.updateConfig(currentCursorConfig);
        break;
      case 'outline:reveal':
        revealHeadingAt(message.pos);
        break;
      case 'search:open':
        searchBar.open(Boolean(message.withReplace));
        break;
      case 'clipboard:pastePlain': {
        const view = getView();
        if (view) {
          insertPlainText(view, message.text);
          view.focus();
        }
        break;
      }
      case 'export:png': {
        const stem = currentFileName.replace(/\.[^.]+$/, '') || 'document';
        void exportEditorToPngBase64(editorHost, { pixelRatio: message.scale })
          .then((base64Data) => {
            bridge.send({
              type: 'export:pngResult',
              base64Data,
              suggestedName: `${stem}.png`,
            });
          })
          .catch((error) => {
            bridge.send({
              type: 'export:pngResult',
              base64Data: null,
              suggestedName: `${stem}.png`,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        break;
      }
      default:
        break;
    }
  };

  bridge.onMessage(handleHostMessage);

  window.addEventListener('beforeunload', () => {
    if (scrollSaveTimer) {
      clearTimeout(scrollSaveTimer);
    }
    persistCurrentViewState();
    window.removeEventListener('scroll', handleScroll);
    detachBlankAreaSelect();
    syncController.flush();
    searchBar.dispose();
    contextMenu.dispose();
    editorCore?.destroy();
    monacoPool.dispose();
    themeManager.dispose();
  });

  bridge.send({ type: 'webview:ready' });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
