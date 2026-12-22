import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentSyncController } from '../src/web/bridge/documentSync';
import { createMockHostBridge } from '../src/web/bridge/hostBridge';

describe('DocumentSyncController 与 MockHostBridge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('本地编辑按节流窗口合并写回并递增 rev', () => {
    const bridge = createMockHostBridge('# Hello');
    const onExternalMarkdown = vi.fn();
    const onDirtyChange = vi.fn();

    const sync = new DocumentSyncController({
      bridge,
      debounceMs: 180,
      onExternalMarkdown,
      onDirtyChange,
    });

    sync.init('# Hello', 0);
    sync.notifyLocalEdit('# Hello W');
    sync.notifyLocalEdit('# Hello World');

    expect(bridge.sentMessages).toHaveLength(0);
    expect(sync.isDirty()).toBe(true);
    expect(onDirtyChange).toHaveBeenCalledWith(true);

    vi.advanceTimersByTime(179);
    expect(bridge.sentMessages).toHaveLength(0);

    vi.advanceTimersByTime(1);
    expect(bridge.sentMessages).toEqual([
      {
        type: 'doc:edit',
        markdown: '# Hello World',
        rev: 1,
      },
    ]);
    expect(bridge.getMarkdown()).toBe('# Hello World');
    expect(sync.getRev()).toBe(1);

    sync.dispose();
  });

  it('flush 立即写回待同步内容且不会在定时器到期后重复发送', () => {
    const bridge = createMockHostBridge('init');
    const sync = new DocumentSyncController({
      bridge,
      debounceMs: 180,
      onExternalMarkdown: vi.fn(),
    });

    sync.init('init', 2);
    sync.notifyLocalEdit('updated');
    sync.flush();

    expect(bridge.sentMessages).toEqual([
      {
        type: 'doc:edit',
        markdown: 'updated',
        rev: 3,
      },
    ]);

    vi.advanceTimersByTime(500);
    expect(bridge.sentMessages).toHaveLength(1);

    sync.dispose();
  });

  it('收到与本地最新内容一致的 doc:externalUpdate 时忽略回环，内容不同时触发回调', () => {
    const bridge = createMockHostBridge('v1');
    const onExternalMarkdown = vi.fn();
    const sync = new DocumentSyncController({
      bridge,
      debounceMs: 180,
      onExternalMarkdown,
    });

    sync.init('v1', 1);
    sync.notifyLocalEdit('v2');
    sync.flush();

    // 回环：宿主回传刚刚写入的内容
    sync.handleExternalUpdate('v2', 2);
    expect(onExternalMarkdown).not.toHaveBeenCalled();

    // 待发送期间收到与最新本地编辑一致的外部回声也应忽略
    sync.notifyLocalEdit('v3');
    sync.handleExternalUpdate('v3', 3);
    expect(onExternalMarkdown).not.toHaveBeenCalled();

    // 真正的外部修改：触发回调并更新 rev
    sync.handleExternalUpdate('external-v4', 4);
    expect(onExternalMarkdown).toHaveBeenCalledTimes(1);
    expect(onExternalMarkdown).toHaveBeenCalledWith('external-v4', 4);
    expect(sync.getRev()).toBe(4);

    sync.dispose();
  });

  it('handleSaved 在保存版本追上当前 rev 后清除脏态', () => {
    const bridge = createMockHostBridge('a');
    const onSaved = vi.fn();
    const onDirtyChange = vi.fn();

    const sync = new DocumentSyncController({
      bridge,
      debounceMs: 180,
      onExternalMarkdown: vi.fn(),
      onSaved,
      onDirtyChange,
    });

    sync.init('a', 0);
    sync.notifyLocalEdit('ab');
    sync.flush();
    expect(sync.isDirty()).toBe(true);

    // 旧 rev 的保存通知不会清脏态
    sync.handleSaved(0);
    expect(sync.isDirty()).toBe(true);

    // 当前 rev 保存后清除脏态
    sync.handleSaved(1);
    expect(sync.isDirty()).toBe(false);
    expect(onSaved).toHaveBeenLastCalledWith(1);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    sync.dispose();
  });

  it('createMockHostBridge 支持 webview:ready 初始化、asset:resolve 与 asset:save 往返', async () => {
    const bridge = createMockHostBridge('# Doc', {
      themeMode: 'dark',
      imageDir: 'assets/img',
    });

    const received: unknown[] = [];
    const unsubscribe = bridge.onMessage((msg) => {
      received.push(msg);
    });

    bridge.send({ type: 'webview:ready' });
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      type: 'doc:init',
      markdown: '# Doc',
      rev: 0,
      config: {
        themeMode: 'dark',
        imageDir: 'assets/img',
      },
    });

    const resolvedUri = await bridge.resolveAsset('./pic.png');
    expect(resolvedUri).toBe('mock-webview://./pic.png');

    const saved = await bridge.saveAsset('demo.png', 'image/png', 'AAAA');
    expect(saved).toEqual({
      relativePath: 'assets/img/demo.png',
      webviewUri: 'mock-webview://assets/img/demo.png',
      error: undefined,
    });

    unsubscribe();
  });
});
