export interface PersistedViewState {
  scrollTop?: number;
  selectionAnchor?: number;
  selectionHead?: number;
  outlineOpen?: boolean;
  foldedIds?: string[];
}

export interface WebviewStateAdapter {
  getState<T = unknown>(): T | undefined;
  setState<T = unknown>(state: T): T;
}

interface StoredEnvelope {
  version: 1;
  files: Record<string, PersistedViewState>;
}

const STORAGE_KEY = 'surface-markdown:view-state:v1';
const ENVELOPE_FIELD = '__smViewState';

let cachedGlobalAdapter: WebviewStateAdapter | null | undefined;
const memoryFallback = new Map<string, PersistedViewState>();

function cloneViewState(state: PersistedViewState | undefined): PersistedViewState {
  if (!state || typeof state !== 'object') {
    return {};
  }
  const cloned: PersistedViewState = {};
  if (typeof state.scrollTop === 'number' && Number.isFinite(state.scrollTop)) {
    cloned.scrollTop = state.scrollTop;
  }
  if (typeof state.selectionAnchor === 'number' && Number.isFinite(state.selectionAnchor)) {
    cloned.selectionAnchor = state.selectionAnchor;
  }
  if (typeof state.selectionHead === 'number' && Number.isFinite(state.selectionHead)) {
    cloned.selectionHead = state.selectionHead;
  }
  if (typeof state.outlineOpen === 'boolean') {
    cloned.outlineOpen = state.outlineOpen;
  }
  if (Array.isArray(state.foldedIds)) {
    cloned.foldedIds = state.foldedIds.filter((id): id is string => typeof id === 'string');
  }
  return cloned;
}

function resolveDefaultAdapter(): WebviewStateAdapter | null {
  if (cachedGlobalAdapter !== undefined) {
    return cachedGlobalAdapter;
  }

  const globalObj = globalThis as {
    __surfaceMarkdownVsCodeApi?: WebviewStateAdapter;
    acquireVsCodeApi?: () => WebviewStateAdapter;
  };

  if (
    globalObj.__surfaceMarkdownVsCodeApi &&
    typeof globalObj.__surfaceMarkdownVsCodeApi.getState === 'function' &&
    typeof globalObj.__surfaceMarkdownVsCodeApi.setState === 'function'
  ) {
    cachedGlobalAdapter = globalObj.__surfaceMarkdownVsCodeApi;
    return cachedGlobalAdapter;
  }

  if (typeof globalObj.acquireVsCodeApi === 'function') {
    try {
      const api = globalObj.acquireVsCodeApi();
      if (api && typeof api.getState === 'function' && typeof api.setState === 'function') {
        cachedGlobalAdapter = api;
        return cachedGlobalAdapter;
      }
    } catch {
      // acquireVsCodeApi may have already been invoked elsewhere; gracefully fall back
    }
  }

  cachedGlobalAdapter = null;
  return null;
}

function readEnvelopeFromAdapter(adapter: WebviewStateAdapter): {
  root: Record<string, unknown>;
  envelope: StoredEnvelope;
} {
  try {
    const raw = adapter.getState<Record<string, unknown>>();
    const root = raw && typeof raw === 'object' ? { ...raw } : {};
    const existing = root[ENVELOPE_FIELD] as StoredEnvelope | undefined;
    if (existing && existing.version === 1 && existing.files && typeof existing.files === 'object') {
      return {
        root,
        envelope: {
          version: 1,
          files: { ...existing.files },
        },
      };
    }
    return { root, envelope: { version: 1, files: {} } };
  } catch {
    return { root: {}, envelope: { version: 1, files: {} } };
  }
}

function readEnvelopeFromSessionStorage(): StoredEnvelope | null {
  try {
    if (typeof sessionStorage === 'undefined') {
      return null;
    }
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { version: 1, files: {} };
    }
    const parsed = JSON.parse(raw) as StoredEnvelope;
    if (parsed && parsed.version === 1 && parsed.files && typeof parsed.files === 'object') {
      return {
        version: 1,
        files: { ...parsed.files },
      };
    }
    return { version: 1, files: {} };
  } catch {
    return null;
  }
}

function writeEnvelopeToSessionStorage(envelope: StoredEnvelope): boolean {
  try {
    if (typeof sessionStorage === 'undefined') {
      return false;
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export class ViewStateStore {
  private fileName: string;
  private readonly adapter: WebviewStateAdapter | null;

  constructor(fileName = 'default', adapter?: WebviewStateAdapter | null) {
    this.fileName = fileName || 'default';
    this.adapter = adapter !== undefined ? adapter : resolveDefaultAdapter();
  }

  getFileName(): string {
    return this.fileName;
  }

  setFileName(fileName: string): void {
    this.fileName = fileName || 'default';
  }

  load(): PersistedViewState {
    if (this.adapter) {
      const { envelope } = readEnvelopeFromAdapter(this.adapter);
      return cloneViewState(envelope.files[this.fileName]);
    }

    const sessionEnvelope = readEnvelopeFromSessionStorage();
    if (sessionEnvelope) {
      return cloneViewState(sessionEnvelope.files[this.fileName]);
    }

    return cloneViewState(memoryFallback.get(this.fileName));
  }

  save(patch: Partial<PersistedViewState>): void {
    const current = this.load();
    const merged = cloneViewState({
      ...current,
      ...patch,
    });

    if (this.adapter) {
      const { root, envelope } = readEnvelopeFromAdapter(this.adapter);
      envelope.files[this.fileName] = merged;
      root[ENVELOPE_FIELD] = envelope;
      try {
        this.adapter.setState(root);
        return;
      } catch {
        // Fall through to secondary storage if adapter fails
      }
    }

    const sessionEnvelope = readEnvelopeFromSessionStorage();
    if (sessionEnvelope) {
      sessionEnvelope.files[this.fileName] = merged;
      if (writeEnvelopeToSessionStorage(sessionEnvelope)) {
        return;
      }
    }

    memoryFallback.set(this.fileName, merged);
  }

  clear(): void {
    if (this.adapter) {
      const { root, envelope } = readEnvelopeFromAdapter(this.adapter);
      delete envelope.files[this.fileName];
      root[ENVELOPE_FIELD] = envelope;
      try {
        this.adapter.setState(root);
        return;
      } catch {
        // Fall through
      }
    }

    const sessionEnvelope = readEnvelopeFromSessionStorage();
    if (sessionEnvelope) {
      delete sessionEnvelope.files[this.fileName];
      if (writeEnvelopeToSessionStorage(sessionEnvelope)) {
        return;
      }
    }

    memoryFallback.delete(this.fileName);
  }
}
