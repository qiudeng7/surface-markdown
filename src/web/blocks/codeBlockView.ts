import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { Selection, TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import {
  SUPPORTED_LANGUAGES,
  normalizeMonacoLanguage,
  type MonacoCodePool,
} from './monacoPool';

class CodeBlockNodeView implements NodeView {
  public readonly dom: HTMLElement;
  private node: PMNode;
  private readonly view: EditorView;
  private readonly getPos: () => number | undefined;
  private readonly pool: MonacoCodePool;

  private readonly langBtn: HTMLButtonElement;
  private readonly langLabel: HTMLSpanElement;
  private langPopover: HTMLDivElement | null = null;
  private readonly copyBtn: HTMLButtonElement;
  private readonly deleteBtn: HTMLButtonElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly staticPre: HTMLPreElement;
  private readonly editorMount: HTMLDivElement;

  private isEditing = false;
  private updatingFromMonaco = false;
  private renderToken = 0;
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    node: PMNode,
    view: EditorView,
    getPos: () => number | undefined,
    pool: MonacoCodePool,
  ) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.pool = pool;

    this.dom = document.createElement('div');
    this.dom.className = 'sm-code-wrapper';
    this.dom.contentEditable = 'false';

    const header = document.createElement('div');
    header.className = 'sm-code-header';

    this.langBtn = document.createElement('button');
    this.langBtn.type = 'button';
    this.langBtn.className = 'sm-code-lang-btn';
    this.langBtn.setAttribute('aria-label', 'Code language');
    this.langBtn.setAttribute('aria-haspopup', 'listbox');
    this.langBtn.setAttribute('aria-expanded', 'false');

    this.langLabel = document.createElement('span');
    this.langLabel.className = 'sm-code-lang-label';
    const caret = document.createElement('span');
    caret.className = 'sm-code-lang-caret';
    caret.textContent = '▾';
    this.langBtn.append(this.langLabel, caret);
    this.syncLanguageSelect(String(node.attrs.language || ''));
    this.langBtn.addEventListener('click', this.handleLangBtnClick);

    this.copyBtn = document.createElement('button');
    this.copyBtn.type = 'button';
    this.copyBtn.className = 'sm-code-copy-btn';
    this.copyBtn.textContent = 'Copy';
    this.copyBtn.addEventListener('click', this.handleCopyClick);

    this.deleteBtn = document.createElement('button');
    this.deleteBtn.type = 'button';
    this.deleteBtn.className = 'sm-code-delete-btn';
    this.deleteBtn.textContent = 'Delete';
    this.deleteBtn.title = 'Delete code block';
    this.deleteBtn.addEventListener('click', this.handleDeleteClick);

    const actions = document.createElement('div');
    actions.className = 'sm-code-actions';
    actions.append(this.copyBtn, this.deleteBtn);

    header.appendChild(this.langBtn);
    header.appendChild(actions);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'sm-code-body';

    this.staticPre = document.createElement('pre');
    this.staticPre.className = 'sm-code-static';

    this.editorMount = document.createElement('div');
    this.editorMount.className = 'sm-code-editor-mount';
    this.editorMount.style.display = 'none';

    this.bodyEl.appendChild(this.staticPre);
    this.bodyEl.appendChild(this.editorMount);
    this.bodyEl.addEventListener('click', this.handleBodyClick);

    this.dom.appendChild(header);
    this.dom.appendChild(this.bodyEl);

    void this.renderStatic();
  }

  public selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
    this.activate();
  }

  public deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
    if (this.isEditing) {
      this.deactivate();
    }
  }

  public update(node: PMNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }

    const prevLang = String(this.node.attrs.language || '');
    const nextLang = String(node.attrs.language || '');
    const prevCode = this.node.textContent;
    const nextCode = node.textContent;

    this.node = node;

    if (prevLang !== nextLang) {
      this.syncLanguageSelect(nextLang);
      if (this.isEditing) {
        this.pool.updateLanguage(nextLang, this.editorMount);
      }
    }

    if (prevCode !== nextCode && !this.updatingFromMonaco) {
      if (this.isEditing) {
        this.pool.updateCode(nextCode, this.editorMount);
      }
    }

    if (!this.isEditing && (prevLang !== nextLang || prevCode !== nextCode)) {
      void this.renderStatic();
    }

    return true;
  }

  public stopEvent(): boolean {
    return true;
  }

  public ignoreMutation(): boolean {
    return true;
  }

  public destroy(): void {
    if (this.isEditing) {
      this.pool.detach(this.editorMount);
      this.isEditing = false;
    }
    this.closeLangPopover();
    if (this.copyTimer !== null) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
    this.langBtn.removeEventListener('click', this.handleLangBtnClick);
    this.copyBtn.removeEventListener('click', this.handleCopyClick);
    this.deleteBtn.removeEventListener('click', this.handleDeleteClick);
    this.bodyEl.removeEventListener('click', this.handleBodyClick);
  }

  private syncLanguageSelect(rawLang: string): void {
    const normalized = normalizeMonacoLanguage(rawLang);
    this.dom.dataset.language = rawLang;
    this.langLabel.textContent = normalized;
    this.langBtn.dataset.language = normalized;
  }

  private async renderStatic(): Promise<void> {
    const token = ++this.renderToken;
    const code = this.node.textContent;
    const lang = String(this.node.attrs.language || '');
    const html = await this.pool.colorize(code, lang);
    if (token !== this.renderToken) {
      return;
    }
    this.staticPre.innerHTML = html || '&nbsp;';
  }

  private activate(): void {
    if (this.isEditing) {
      return;
    }
    this.isEditing = true;
    this.dom.classList.add('is-editing');
    this.staticPre.style.display = 'none';
    this.editorMount.style.display = 'block';

    this.pool.attach(this.editorMount, {
      code: this.node.textContent,
      language: String(this.node.attrs.language || ''),
      onChange: (nextCode) => this.commitCodeChange(nextCode),
      onBlur: () => this.deactivate(),
      onExitUp: () => this.exitUp(),
      onExitDown: () => this.exitDown(),
      onDeleteEmpty: () => this.deleteSelf(),
    });
  }

  private deactivate(): void {
    if (!this.isEditing) {
      return;
    }
    this.isEditing = false;
    this.dom.classList.remove('is-editing');
    this.pool.detach(this.editorMount);
    this.editorMount.style.display = 'none';
    this.staticPre.style.display = '';
    void this.renderStatic();
  }

  private commitCodeChange(nextCode: string): void {
    if (nextCode === this.node.textContent) {
      return;
    }
    const pos = this.getPos();
    if (typeof pos !== 'number') {
      return;
    }
    const { state } = this.view;
    const from = pos + 1;
    const to = pos + 1 + this.node.content.size;
    const content = nextCode ? Fragment.from(state.schema.text(nextCode)) : Fragment.empty;

    this.updatingFromMonaco = true;
    try {
      const tr = state.tr.replaceWith(from, to, content);
      this.view.dispatch(tr);
    } finally {
      this.updatingFromMonaco = false;
    }
  }

  private exitUp(): void {
    this.deactivate();
    const pos = this.getPos();
    if (typeof pos !== 'number') {
      return;
    }
    const { state } = this.view;
    let tr = state.tr;
    if (pos > 0) {
      const selection = Selection.near(tr.doc.resolve(pos), -1);
      tr = tr.setSelection(selection).scrollIntoView();
    } else {
      const paragraphType = state.schema.nodes.paragraph;
      if (paragraphType) {
        tr = tr.insert(0, paragraphType.create());
        tr = tr.setSelection(TextSelection.create(tr.doc, 1)).scrollIntoView();
      }
    }
    this.view.dispatch(tr);
    this.view.focus();
  }

  private exitDown(): void {
    this.deactivate();
    const pos = this.getPos();
    if (typeof pos !== 'number') {
      return;
    }
    const { state } = this.view;
    const afterPos = pos + this.node.nodeSize;
    let tr = state.tr;

    if (afterPos < tr.doc.content.size) {
      const selection = Selection.near(tr.doc.resolve(afterPos), 1);
      tr = tr.setSelection(selection).scrollIntoView();
    } else {
      const paragraphType = state.schema.nodes.paragraph;
      if (paragraphType) {
        tr = tr.insert(afterPos, paragraphType.create());
        tr = tr.setSelection(TextSelection.create(tr.doc, afterPos + 1)).scrollIntoView();
      }
    }
    this.view.dispatch(tr);
    this.view.focus();
  }

  private readonly handleBodyClick = (): void => {
    this.activate();
  };

  private readonly handleLangBtnClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    if (this.langPopover) {
      this.closeLangPopover();
      return;
    }
    this.openLangPopover();
  };

  private openLangPopover(): void {
    this.closeLangPopover();
    const currentLang = normalizeMonacoLanguage(String(this.node.attrs.language || ''));
    const allLangs = SUPPORTED_LANGUAGES.includes(currentLang as (typeof SUPPORTED_LANGUAGES)[number])
      ? [...SUPPORTED_LANGUAGES]
      : [currentLang, ...SUPPORTED_LANGUAGES];

    const popover = document.createElement('div');
    popover.className = 'sm-code-lang-popover';
    popover.setAttribute('role', 'listbox');

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'sm-code-lang-search';
    searchInput.placeholder = 'Filter language...';

    const listEl = document.createElement('div');
    listEl.className = 'sm-code-lang-list';

    let filtered = allLangs;
    let activeIndex = Math.max(0, filtered.indexOf(currentLang));

    const renderList = (): void => {
      listEl.innerHTML = '';
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'sm-code-lang-empty';
        empty.textContent = 'No match';
        listEl.appendChild(empty);
        return;
      }
      filtered.forEach((lang, idx) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'sm-code-lang-option';
        item.dataset.lang = lang;
        if (lang === currentLang) {
          item.classList.add('is-selected');
        }
        if (idx === activeIndex) {
          item.classList.add('is-active');
        }
        item.textContent = lang;
        item.addEventListener('mousedown', (ev) => {
          ev.preventDefault();
          this.applyLanguage(lang);
          this.closeLangPopover();
        });
        listEl.appendChild(item);
      });
    };

    searchInput.addEventListener('input', () => {
      const q = searchInput.value.trim().toLowerCase();
      filtered = q ? allLangs.filter((l) => l.toLowerCase().includes(q)) : allLangs;
      activeIndex = 0;
      renderList();
    });

    searchInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        this.closeLangPopover();
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (filtered.length > 0) {
          activeIndex = (activeIndex + 1) % filtered.length;
          renderList();
        }
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (filtered.length > 0) {
          activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
          renderList();
        }
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        const chosen = filtered[activeIndex] ?? searchInput.value.trim();
        if (chosen) {
          this.applyLanguage(chosen);
        }
        this.closeLangPopover();
      }
    });

    popover.append(searchInput, listEl);
    document.body.appendChild(popover);

    const rect = this.langBtn.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - 200);
    popover.style.left = `${Math.min(rect.left, maxLeft)}px`;
    popover.style.top = `${rect.bottom + 4}px`;

    this.langPopover = popover;
    this.langBtn.setAttribute('aria-expanded', 'true');
    renderList();
    searchInput.focus();

    document.addEventListener('mousedown', this.handleOutsidePointerDown, true);
    window.addEventListener('scroll', this.closeLangPopover, true);
  }

  private readonly handleOutsidePointerDown = (event: MouseEvent): void => {
    const target = event.target as Node | null;
    if (
      this.langPopover &&
      target &&
      !this.langPopover.contains(target) &&
      !this.langBtn.contains(target)
    ) {
      this.closeLangPopover();
    }
  };

  private readonly closeLangPopover = (): void => {
    if (this.langPopover) {
      this.langPopover.remove();
      this.langPopover = null;
    }
    this.langBtn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', this.handleOutsidePointerDown, true);
    window.removeEventListener('scroll', this.closeLangPopover, true);
  };

  private applyLanguage(langValue: string): void {
    const pos = this.getPos();
    if (typeof pos !== 'number') {
      return;
    }
    const nextLang = langValue === 'plaintext' ? '' : langValue;
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      language: nextLang,
    });
    this.view.dispatch(tr);
  }

  private readonly handleCopyClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const text = this.node.textContent;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {
        // Ignore clipboard denial in restricted webviews
      });
    }
    this.copyBtn.textContent = 'Copied';
    if (this.copyTimer !== null) {
      clearTimeout(this.copyTimer);
    }
    this.copyTimer = setTimeout(() => {
      this.copyBtn.textContent = 'Copy';
      this.copyTimer = null;
    }, 1500);
  };

  private readonly handleDeleteClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    this.deleteSelf();
  };

  private deleteSelf(): void {
    this.deactivate();
    const pos = this.getPos();
    if (typeof pos !== 'number') {
      return;
    }
    const { state } = this.view;
    const from = pos;
    const to = pos + this.node.nodeSize;
    const paraType = state.schema.nodes.paragraph;
    let tr = state.tr;
    if (state.doc.childCount === 1 && paraType) {
      tr = tr.replaceWith(from, to, paraType.create());
      tr = tr.setSelection(TextSelection.create(tr.doc, from + 1));
    } else {
      tr = tr.delete(from, to);
      const nextPos = Math.min(from, tr.doc.content.size);
      tr = tr.setSelection(Selection.near(tr.doc.resolve(nextPos)));
    }
    this.view.dispatch(tr.scrollIntoView());
    this.view.focus();
  }
}

export function createCodeBlockNodeView(pool: MonacoCodePool): NodeViewConstructor {
  return (node, view, getPos) => new CodeBlockNodeView(node, view, getPos, pool);
}
