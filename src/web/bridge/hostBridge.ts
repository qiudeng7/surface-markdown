import {
  DEFAULT_EDITOR_CONFIG,
  type EditorConfig,
  type HostToWebMessage,
  type WebToHostMessage,
} from '../../shared/protocol';

export interface SaveAssetResult {
  relativePath: string | null;
  webviewUri: string | null;
  error?: string;
}

export interface HostBridge {
  send(msg: WebToHostMessage): void;
  onMessage(handler: (msg: HostToWebMessage) => void): () => void;
  resolveAsset(src: string): Promise<string | null>;
  saveAsset(fileName: string, mimeType: string, base64Data: string): Promise<SaveAssetResult>;
  pickAsset(): Promise<{ relativePath: string | null; webviewUri: string | null }>;
}

interface VsCodeWebviewApi {
  postMessage(message: unknown): void;
  getState<T = unknown>(): T | undefined;
  setState<T = unknown>(state: T): T;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeWebviewApi;
  }
}

let cachedVsCodeApi: VsCodeWebviewApi | null = null;

function acquireVsCodeApiOnce(): VsCodeWebviewApi {
  if (cachedVsCodeApi) {
    return cachedVsCodeApi;
  }
  if (typeof window !== 'undefined' && typeof window.acquireVsCodeApi === 'function') {
    cachedVsCodeApi = window.acquireVsCodeApi();
    (globalThis as { __surfaceMarkdownVsCodeApi?: VsCodeWebviewApi }).__surfaceMarkdownVsCodeApi =
      cachedVsCodeApi;
    return cachedVsCodeApi;
  }
  throw new Error('VSCode Webview API is unavailable in this environment');
}

function createRequestHelpers(
  send: (msg: WebToHostMessage) => void,
  onMessage: (handler: (msg: HostToWebMessage) => void) => () => void,
): Pick<HostBridge, 'resolveAsset' | 'saveAsset' | 'pickAsset'> {
  let nextRequestId = 1;
  const makeRequestId = (prefix: string): string => `${prefix}-${nextRequestId++}`;

  const pendingResolves = new Map<string, (uri: string | null) => void>();
  const pendingSaves = new Map<string, (result: SaveAssetResult) => void>();
  const pendingPicks = new Map<
    string,
    (result: { relativePath: string | null; webviewUri: string | null }) => void
  >();

  onMessage((msg) => {
    if (msg.type === 'asset:resolved') {
      const resolver = pendingResolves.get(msg.requestId);
      if (resolver) {
        pendingResolves.delete(msg.requestId);
        resolver(msg.webviewUri);
      }
    } else if (msg.type === 'asset:saved') {
      const resolver = pendingSaves.get(msg.requestId);
      if (resolver) {
        pendingSaves.delete(msg.requestId);
        resolver({
          relativePath: msg.relativePath,
          webviewUri: msg.webviewUri,
          error: msg.error,
        });
      }
    } else if (msg.type === 'asset:picked') {
      const resolver = pendingPicks.get(msg.requestId);
      if (resolver) {
        pendingPicks.delete(msg.requestId);
        resolver({
          relativePath: msg.relativePath,
          webviewUri: msg.webviewUri,
        });
      }
    }
  });

  return {
    resolveAsset(src: string): Promise<string | null> {
      const requestId = makeRequestId('resolve');
      return new Promise((resolve) => {
        pendingResolves.set(requestId, resolve);
        send({ type: 'asset:resolve', requestId, src });
      });
    },
    saveAsset(fileName: string, mimeType: string, base64Data: string): Promise<SaveAssetResult> {
      const requestId = makeRequestId('save');
      return new Promise((resolve) => {
        pendingSaves.set(requestId, resolve);
        send({ type: 'asset:save', requestId, fileName, mimeType, base64Data });
      });
    },
    pickAsset(): Promise<{ relativePath: string | null; webviewUri: string | null }> {
      const requestId = makeRequestId('pick');
      return new Promise((resolve) => {
        pendingPicks.set(requestId, resolve);
        send({ type: 'asset:pick', requestId });
      });
    },
  };
}

export function createVsCodeHostBridge(): HostBridge {
  const api = acquireVsCodeApiOnce();
  const handlers = new Set<(msg: HostToWebMessage) => void>();

  const listener = (event: MessageEvent): void => {
    const data = event.data;
    if (!data || typeof data !== 'object' || !('type' in data)) {
      return;
    }
    const msg = data as HostToWebMessage;
    for (const handler of handlers) {
      handler(msg);
    }
  };

  window.addEventListener('message', listener);

  const send = (msg: WebToHostMessage): void => {
    api.postMessage(msg);
  };

  const onMessage = (handler: (msg: HostToWebMessage) => void): (() => void) => {
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  };

  const helpers = createRequestHelpers(send, onMessage);

  return {
    send,
    onMessage,
    ...helpers,
  };
}

export interface MockHostBridge extends HostBridge {
  readonly sentMessages: WebToHostMessage[];
  emitHostMessage(msg: HostToWebMessage): void;
  getMarkdown(): string;
  getRev(): number;
}

export function createMockHostBridge(
  initialMarkdown = '',
  initialConfig: Partial<EditorConfig> = {},
): MockHostBridge {
  const handlers = new Set<(msg: HostToWebMessage) => void>();
  const sentMessages: WebToHostMessage[] = [];
  const config: EditorConfig = {
    ...DEFAULT_EDITOR_CONFIG,
    ...initialConfig,
    customColors: {
      ...DEFAULT_EDITOR_CONFIG.customColors,
      ...initialConfig.customColors,
    },
  };

  let currentMarkdown = initialMarkdown;
  let currentRev = 0;

  const emitHostMessage = (msg: HostToWebMessage): void => {
    for (const handler of [...handlers]) {
      handler(msg);
    }
  };

  const onMessage = (handler: (msg: HostToWebMessage) => void): (() => void) => {
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  };

  const send = (msg: WebToHostMessage): void => {
    sentMessages.push(msg);

    switch (msg.type) {
      case 'webview:ready':
        emitHostMessage({
          type: 'doc:init',
          markdown: currentMarkdown,
          rev: currentRev,
          config,
          fileName: 'untitled.md',
        });
        break;
      case 'doc:edit':
        currentMarkdown = msg.markdown;
        currentRev = Math.max(currentRev, msg.rev);
        break;
      case 'asset:resolve':
        emitHostMessage({
          type: 'asset:resolved',
          requestId: msg.requestId,
          src: msg.src,
          webviewUri: msg.src ? `mock-webview://${msg.src.replace(/^\/+/, '')}` : null,
        });
        break;
      case 'asset:save': {
        const cleanName = msg.fileName || 'image.png';
        const dir = config.imageDir.replace(/^\/+|\/+$/g, '') || 'images';
        const relativePath = `${dir}/${cleanName}`;
        emitHostMessage({
          type: 'asset:saved',
          requestId: msg.requestId,
          relativePath,
          webviewUri: `mock-webview://${relativePath}`,
        });
        break;
      }
      case 'link:open':
      case 'view:switchSource':
      case 'view:reload':
        break;
    }
  };

  const helpers = createRequestHelpers(send, onMessage);

  return {
    sentMessages,
    send,
    onMessage,
    emitHostMessage,
    getMarkdown: () => currentMarkdown,
    getRev: () => currentRev,
    ...helpers,
  };
}
