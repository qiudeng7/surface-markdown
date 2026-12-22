import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView, NodeViewConstructor, ViewMutationRecord } from 'prosemirror-view';

class PlainListItemNodeView implements NodeView {
  public readonly dom: HTMLLIElement;
  public readonly contentDOM: HTMLLIElement;
  private node: PMNode;

  constructor(node: PMNode) {
    this.node = node;
    this.dom = document.createElement('li');
    this.contentDOM = this.dom;
  }

  public update(node: PMNode): boolean {
    if (node.type !== this.node.type || node.attrs.checked !== null) {
      return false;
    }
    this.node = node;
    return true;
  }
}

class TaskItemNodeView implements NodeView {
  public readonly dom: HTMLLIElement;
  public readonly contentDOM: HTMLDivElement;
  private node: PMNode;
  private readonly view: EditorView;
  private readonly getPos: () => number | undefined;
  private readonly checkboxWrapper: HTMLLabelElement;
  private readonly checkbox: HTMLInputElement;

  constructor(node: PMNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;

    const checked = Boolean(node.attrs.checked);

    this.dom = document.createElement('li');
    this.dom.className = 'sm-task-item';
    this.dom.dataset.taskItem = 'true';
    this.dom.dataset.checked = String(checked);

    this.checkboxWrapper = document.createElement('label');
    this.checkboxWrapper.className = 'sm-task-checkbox-wrapper';
    this.checkboxWrapper.contentEditable = 'false';

    this.checkbox = document.createElement('input');
    this.checkbox.type = 'checkbox';
    this.checkbox.className = 'sm-task-checkbox';
    this.checkbox.checked = checked;
    this.checkbox.addEventListener('change', this.handleToggle);

    this.checkboxWrapper.appendChild(this.checkbox);

    this.contentDOM = document.createElement('div');
    this.contentDOM.className = 'sm-task-content';

    this.dom.appendChild(this.checkboxWrapper);
    this.dom.appendChild(this.contentDOM);
  }

  public update(node: PMNode): boolean {
    if (node.type !== this.node.type || node.attrs.checked === null) {
      return false;
    }
    this.node = node;
    const checked = Boolean(node.attrs.checked);
    this.checkbox.checked = checked;
    this.dom.dataset.checked = String(checked);
    return true;
  }

  public stopEvent(event: Event): boolean {
    const target = event.target as Node | null;
    return Boolean(target && this.checkboxWrapper.contains(target));
  }

  public ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (mutation.type === 'selection') {
      return false;
    }
    return this.checkboxWrapper.contains(mutation.target);
  }

  public destroy(): void {
    this.checkbox.removeEventListener('change', this.handleToggle);
  }

  private readonly handleToggle = (): void => {
    const pos = this.getPos();
    if (typeof pos !== 'number') {
      return;
    }
    const nextChecked = !Boolean(this.node.attrs.checked);
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      checked: nextChecked,
    });
    this.view.dispatch(tr);
  };
}

export function createTaskItemNodeView(): NodeViewConstructor {
  return (node, view, getPos) => {
    if (node.attrs.checked === null) {
      return new PlainListItemNodeView(node);
    }
    return new TaskItemNodeView(node, view, getPos);
  };
}
