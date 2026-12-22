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

  private readonly langSelect: HTMLSelectElement;
  private readonly copyBtn: HTMLButtonElement;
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

    this.langSelect = document.createElement('select');
    this.langSelect.className = 'sm-code-lang-select';
    this.langSelect.setAttribute('aria-label', 'Code language');
    for (const lang of SUPPORTED_LANGUAGES) {
      const option = document.createElement('option');
      option.value = lang;
      option.textContent = lang;
      this.langSelect.appendChild(option);
    }
    this.syncLanguageSelect(String(node.attrs.language || ''));
    this.langSelect.addEventListener('change', this.handleLanguageChange);

    this.copyBtn = document.createElement('button');
    this.copyBtn.type = 'button';
    this.copyBtn.className = 'sm-code-copy-btn';
    this.copyBtn.textContent = 'Copy';
    this.copyBtn.addEventListener('click', this.handleCopyClick);

    header.appendChild(this.langSelect);
    header.appendChild(this.copyBtn);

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
    if (this.copyTimer !== null) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
    this.langSelect.removeEventListener('change', this.handleLanguageChange);
    this.copyBtn.removeEventListener('click', this.handleCopyClick);
    this.bodyEl.removeEventListener('click', this.handleBodyClick);
  }

  private syncLanguageSelect(rawLang: string): void {
    const normalized = normalizeMonacoLanguage(rawLang);
    this.dom.dataset.language = rawLang;
    if (!Array.from(this.langSelect.options).some((opt) => opt.value === normalized)) {
      const option = document.createElement('option');
      option.value = normalized;
      option.textContent = normalized;
      this.langSelect.appendChild(option);
    }
    this.langSelect.value = normalized;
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

  private readonly handleLanguageChange = (): void => {
    const pos = this.getPos();
    if (typeof pos !== 'number') {
      return;
    }
    const nextLang = this.langSelect.value === 'plaintext' ? '' : this.langSelect.value;
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      language: nextLang,
    });
    this.view.dispatch(tr);
  };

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
}

export function createCodeBlockNodeView(pool: MonacoCodePool): NodeViewConstructor {
  return (node, view, getPos) => new CodeBlockNodeView(node, view, getPos, pool);
}
