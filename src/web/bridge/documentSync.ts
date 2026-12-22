import type { HostBridge } from './hostBridge';

export interface DocumentSyncOptions {
  bridge: HostBridge;
  debounceMs?: number;
  onExternalMarkdown: (markdown: string, rev: number) => void;
  onSaved?: (rev: number) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export class DocumentSyncController {
  private readonly bridge: HostBridge;
  private readonly debounceMs: number;
  private readonly onExternalMarkdown: (markdown: string, rev: number) => void;
  private readonly onSaved?: (rev: number) => void;
  private readonly onDirtyChange?: (dirty: boolean) => void;

  private rev = 0;
  private savedRev = 0;
  private lastSyncedMarkdown = '';
  private latestLocalMarkdown = '';
  private pendingMarkdown: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(options: DocumentSyncOptions) {
    this.bridge = options.bridge;
    this.debounceMs = options.debounceMs ?? 180;
    this.onExternalMarkdown = options.onExternalMarkdown;
    this.onSaved = options.onSaved;
    this.onDirtyChange = options.onDirtyChange;
  }

  public init(markdown: string, rev: number): void {
    this.clearTimer();
    this.pendingMarkdown = null;
    this.rev = rev;
    this.savedRev = rev;
    this.lastSyncedMarkdown = markdown;
    this.latestLocalMarkdown = markdown;
    this.setDirty(false);
  }

  public notifyLocalEdit(markdown: string): void {
    this.latestLocalMarkdown = markdown;

    if (markdown === this.lastSyncedMarkdown && this.pendingMarkdown === null) {
      return;
    }

    this.pendingMarkdown = markdown;
    this.setDirty(true);

    this.clearTimer();
    if (this.debounceMs <= 0) {
      this.flush();
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.debounceMs);
  }

  public flush(): void {
    this.clearTimer();
    if (this.pendingMarkdown === null) {
      return;
    }

    const markdownToSend = this.pendingMarkdown;
    this.pendingMarkdown = null;

    if (markdownToSend === this.lastSyncedMarkdown) {
      return;
    }

    this.rev += 1;
    this.lastSyncedMarkdown = markdownToSend;
    this.bridge.send({
      type: 'doc:edit',
      markdown: markdownToSend,
      rev: this.rev,
    });
  }

  public handleExternalUpdate(markdown: string, rev: number): void {
    this.rev = Math.max(this.rev, rev);

    if (markdown === this.latestLocalMarkdown || markdown === this.lastSyncedMarkdown) {
      this.lastSyncedMarkdown = markdown;
      if (this.pendingMarkdown === markdown) {
        this.clearTimer();
        this.pendingMarkdown = null;
      }
      return;
    }

    this.clearTimer();
    this.pendingMarkdown = null;
    this.lastSyncedMarkdown = markdown;
    this.latestLocalMarkdown = markdown;
    this.onExternalMarkdown(markdown, this.rev);
  }

  public handleSaved(rev: number): void {
    this.savedRev = Math.max(this.savedRev, rev);
    if (this.pendingMarkdown === null && this.savedRev >= this.rev) {
      this.setDirty(false);
    }
    this.onSaved?.(rev);
  }

  public getRev(): number {
    return this.rev;
  }

  public isDirty(): boolean {
    return this.dirty;
  }

  public dispose(): void {
    this.clearTimer();
    this.pendingMarkdown = null;
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private setDirty(next: boolean): void {
    if (this.dirty !== next) {
      this.dirty = next;
      this.onDirtyChange?.(next);
    }
  }
}
