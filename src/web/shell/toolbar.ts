export interface ToolbarCallbacks {
  onSwitchSource: () => void;
  onReload: () => void;
}

export interface ToolbarHandle {
  element: HTMLElement;
  setFileName(fileName: string): void;
  setDirty(dirty: boolean): void;
  dispose(): void;
}

export function createToolbar(
  container: HTMLElement,
  callbacks: ToolbarCallbacks,
): ToolbarHandle {
  const root = document.createElement('div');
  root.className = 'sm-toolbar';

  const fileEl = document.createElement('span');
  fileEl.className = 'sm-toolbar-file';
  fileEl.textContent = '';

  const statusEl = document.createElement('span');
  statusEl.className = 'sm-toolbar-status';
  statusEl.dataset.dirty = 'false';
  statusEl.textContent = 'Saved';

  const sourceBtn = document.createElement('button');
  sourceBtn.type = 'button';
  sourceBtn.className = 'sm-toolbar-btn';
  sourceBtn.textContent = 'Source';
  sourceBtn.title = 'Switch to VSCode Source Editor';

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'sm-toolbar-btn';
  reloadBtn.textContent = 'Reload';
  reloadBtn.title = 'Reload Editor Webview';

  const handleSwitchSource = (): void => {
    callbacks.onSwitchSource();
  };
  const handleReload = (): void => {
    callbacks.onReload();
  };

  sourceBtn.addEventListener('click', handleSwitchSource);
  reloadBtn.addEventListener('click', handleReload);

  root.append(fileEl, statusEl, sourceBtn, reloadBtn);
  container.appendChild(root);

  return {
    element: root,
    setFileName(fileName: string): void {
      fileEl.textContent = fileName;
      fileEl.title = fileName;
    },
    setDirty(dirty: boolean): void {
      statusEl.dataset.dirty = String(dirty);
      statusEl.textContent = dirty ? 'Unsaved' : 'Saved';
    },
    dispose(): void {
      sourceBtn.removeEventListener('click', handleSwitchSource);
      reloadBtn.removeEventListener('click', handleReload);
      root.remove();
    },
  };
}
