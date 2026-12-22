import * as vscode from 'vscode';
import type { OutlineHeadingPayload } from '../shared/protocol';

interface OutlineTreeNode {
  heading: OutlineHeadingPayload;
  children: OutlineTreeNode[];
}

function buildOutlineTree(headings: OutlineHeadingPayload[]): OutlineTreeNode[] {
  const roots: OutlineTreeNode[] = [];
  const stack: OutlineTreeNode[] = [];

  for (const heading of headings) {
    const node: OutlineTreeNode = { heading, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].heading.level >= heading.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }

  return roots;
}

export class SurfaceOutlineProvider implements vscode.TreeDataProvider<OutlineTreeNode> {
  private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<
    OutlineTreeNode | undefined | void
  >();
  public readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

  private roots: OutlineTreeNode[] = [];

  public setHeadings(headings: OutlineHeadingPayload[]): void {
    this.roots = buildOutlineTree(headings);
    this.onDidChangeTreeDataEmitter.fire();
  }

  public clear(): void {
    if (this.roots.length === 0) {
      return;
    }
    this.roots = [];
    this.onDidChangeTreeDataEmitter.fire();
  }

  public getTreeItem(element: OutlineTreeNode): vscode.TreeItem {
    const collapsibleState =
      element.children.length > 0
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.None;
    const item = new vscode.TreeItem(element.heading.text || 'Untitled', collapsibleState);
    item.id = `${element.heading.id}:${element.heading.pos}`;
    item.description = `H${element.heading.level}`;
    item.iconPath = new vscode.ThemeIcon('symbol-string');
    item.command = {
      command: 'surfaceMarkdown.revealOutlineHeading',
      title: 'Reveal Heading',
      arguments: [element.heading.pos],
    };
    return item;
  }

  public getChildren(element?: OutlineTreeNode): OutlineTreeNode[] {
    return element ? element.children : this.roots;
  }
}
