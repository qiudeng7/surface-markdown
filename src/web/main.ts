import './shell/styles.css';

import { DEFAULT_EDITOR_CONFIG, type HostToWebMessage } from '../shared/protocol';
import { createAutoPairPlugin } from './behavior/autoPair';
import { createClipboardPlugin } from './behavior/clipboard';
import { createMarkdownInputRulesPlugin } from './behavior/inputRules';
import { createVSCodeKeymapPlugin } from './behavior/keymap';
import { createCodeBlockNodeView } from './blocks/codeBlockView';
import { createImageNodeView, createLinkClickPlugin } from './blocks/mediaLink';
import { MonacoCodePool } from './blocks/monacoPool';
import { createTablePlugins } from './blocks/tableView';
import { createTaskItemNodeView } from './blocks/taskList';
import { DocumentSyncController } from './bridge/documentSync';
import { createMockHostBridge, createVsCodeHostBridge, type HostBridge } from './bridge/hostBridge';
import { parseMarkdownToDoc, serializeDocToMarkdown } from './core/codec';
import { createEditorCore, type EditorCore } from './core/editorCore';
import { ThemeManager } from './shell/theme';
import { createToolbar } from './shell/toolbar';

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

  const toolbar = createToolbar(root, {
    onSwitchSource: () => bridge.send({ type: 'view:switchSource' }),
    onReload: () => bridge.send({ type: 'view:reload' }),
  });

  root.appendChild(editorHost);
  app.appendChild(root);

  themeManager.onThemeChange(() => {
    monacoPool.refreshTheme();
  });

  let editorCore: EditorCore | null = null;

  const syncController = new DocumentSyncController({
    bridge,
    onExternalMarkdown: (markdown) => {
      if (!editorCore) {
        return;
      }
      const nextDoc = parseMarkdownToDoc(markdown);
      editorCore.replaceDocWithoutHistory(nextDoc);
    },
    onSaved: () => {
      editorCore?.markSaved();
      toolbar.setDirty(false);
    },
    onDirtyChange: (dirty) => {
      toolbar.setDirty(dirty);
    },
  });

  const mountEditor = (initialMarkdown: string): void => {
    if (editorCore) {
      editorCore.destroy();
      editorCore = null;
    }

    const initialDoc = parseMarkdownToDoc(initialMarkdown);

    editorCore = createEditorCore({
      mount: editorHost,
      initialDoc,
      plugins: [
        ...createTablePlugins(),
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
        const markdown = serializeDocToMarkdown(doc);
        syncController.notifyLocalEdit(markdown);
      },
      onDirtyChange: (dirty) => {
        toolbar.setDirty(dirty);
      },
    });
  };

  const handleHostMessage = (message: HostToWebMessage): void => {
    switch (message.type) {
      case 'doc:init':
        themeManager.apply(message.config);
        monacoPool.refreshTheme();
        toolbar.setFileName(message.fileName);
        syncController.init(message.markdown, message.rev);
        mountEditor(message.markdown);
        toolbar.setDirty(false);
        break;
      case 'doc:externalUpdate':
        syncController.handleExternalUpdate(message.markdown, message.rev);
        break;
      case 'doc:saved':
        syncController.handleSaved(message.rev);
        break;
      case 'config:update':
        themeManager.apply(message.config);
        monacoPool.refreshTheme();
        break;
      default:
        break;
    }
  };

  bridge.onMessage(handleHostMessage);

  window.addEventListener('beforeunload', () => {
    syncController.flush();
    editorCore?.destroy();
    monacoPool.dispose();
    themeManager.dispose();
    toolbar.dispose();
  });

  bridge.send({ type: 'webview:ready' });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
