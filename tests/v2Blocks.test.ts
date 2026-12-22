import { describe, expect, it, vi } from 'vitest';
import { EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { markdownSchema } from '../src/web/core/schema';
import { createFoldingPlugin } from '../src/web/blocks/folding';
import { createTablePlugins } from '../src/web/blocks/tableView';
import { createTableControlsPlugin } from '../src/web/blocks/tableControls';
import { createInlineBubblePlugin } from '../src/web/blocks/inlineBubble';

function createHeadingDoc() {
  const { doc, heading, paragraph } = markdownSchema.nodes;
  return doc.create(null, [
    heading.create({ level: 1 }, markdownSchema.text('Chapter 1')),
    paragraph.create(null, markdownSchema.text('Intro paragraph')),
    heading.create({ level: 2 }, markdownSchema.text('Section 1.1')),
    paragraph.create(null, markdownSchema.text('Section 1.1 body')),
    heading.create({ level: 3 }, markdownSchema.text('Sub 1.1.1')),
    paragraph.create(null, markdownSchema.text('Sub 1.1.1 body')),
    heading.create({ level: 2 }, markdownSchema.text('Section 1.2')),
    paragraph.create(null, markdownSchema.text('Section 1.2 body')),
    heading.create({ level: 1 }, markdownSchema.text('Chapter 2')),
    paragraph.create(null, markdownSchema.text('Chapter 2 body')),
  ]);
}

function createNestedListDoc() {
  const { doc, bullet_list, list_item, paragraph } = markdownSchema.nodes;
  return doc.create(null, [
    bullet_list.create(null, [
      list_item.create({ checked: null }, [
        paragraph.create(null, markdownSchema.text('Parent Item')),
        bullet_list.create(null, [
          list_item.create({ checked: null }, [paragraph.create(null, markdownSchema.text('Child A'))]),
          list_item.create({ checked: null }, [paragraph.create(null, markdownSchema.text('Child B'))]),
        ]),
      ]),
      list_item.create({ checked: null }, [paragraph.create(null, markdownSchema.text('Leaf Item'))]),
    ]),
  ]);
}

function createTableWithParagraphDoc() {
  const { doc, paragraph, table, table_row, table_header, table_cell } = markdownSchema.nodes;
  const makeHeader = (text: string) =>
    table_header.create(null, paragraph.create(null, markdownSchema.text(text)));
  const makeCell = (text: string) =>
    table_cell.create(null, paragraph.create(null, markdownSchema.text(text)));

  return doc.create(null, [
    paragraph.create(null, markdownSchema.text('Outside paragraph')),
    table.create(null, [
      table_row.create(null, [makeHeader('H1'), makeHeader('H2')]),
      table_row.create(null, [makeCell('A1'), makeCell('B1')]),
      table_row.create(null, [makeCell('A2'), makeCell('B2')]),
    ]),
  ]);
}

describe('createFoldingPlugin 标题与嵌套列表折叠', () => {
  it('折叠二级标题时隐藏其下所有块并在遇到同级或更高级标题时停止，且展示计数徽标', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const onFoldChange = vi.fn();
    const { plugin, controller } = createFoldingPlugin({ onFoldChange });

    const view = new EditorView(container, {
      state: EditorState.create({
        doc: createHeadingDoc(),
        plugins: [plugin],
      }),
    });

    const toggles = container.querySelectorAll<HTMLButtonElement>('.sm-fold-toggle');
    expect(toggles).toHaveLength(5);

    // 折叠 Section 1.1 (index=1, level=2)
    const section11Id = toggles[1].dataset.foldId!;
    expect(section11Id).toBe('h:1:2:Section_1.1');

    toggles[1].click();

    expect(controller.getFoldedIds()).toEqual([section11Id]);
    expect(onFoldChange).toHaveBeenCalledWith([section11Id]);

    const children = Array.from(view.dom.children) as HTMLElement[];
    // 0: H1 Chapter 1, 1: P Intro, 2: H2 Section 1.1, 3: P 1.1 body, 4: H3 Sub, 5: P Sub body,
    // 6: H2 Section 1.2, 7: P 1.2 body, 8: H1 Chapter 2, 9: P Chapter 2 body
    expect(children[2].classList.contains('sm-is-folded')).toBe(true);
    const badge = children[2].querySelector('.sm-fold-badge');
    expect(badge?.textContent).toBe('+3');

    // 被隐藏的块：3, 4, 5
    expect(children[3].classList.contains('sm-folded-hidden')).toBe(true);
    expect(children[4].classList.contains('sm-folded-hidden')).toBe(true);
    expect(children[5].classList.contains('sm-folded-hidden')).toBe(true);

    // 遇到同级标题 Section 1.2 停止隐藏
    expect(children[6].classList.contains('sm-folded-hidden')).toBe(false);
    expect(children[7].classList.contains('sm-folded-hidden')).toBe(false);
    expect(children[8].classList.contains('sm-folded-hidden')).toBe(false);

    // 折叠 H1 Chapter 1 时应隐藏直到 Chapter 2（更高级/同级）为止
    const chapter1Id = toggles[0].dataset.foldId!;
    controller.setFoldedIds(view, [chapter1Id]);
    expect(controller.getFoldedIds()).toEqual([chapter1Id]);

    const updatedChildren = Array.from(view.dom.children) as HTMLElement[];
    expect(updatedChildren[0].classList.contains('sm-is-folded')).toBe(true);
    for (let idx = 1; idx <= 7; idx += 1) {
      expect(updatedChildren[idx].classList.contains('sm-folded-hidden')).toBe(true);
    }
    expect(updatedChildren[8].classList.contains('sm-folded-hidden')).toBe(false);
    expect(updatedChildren[9].classList.contains('sm-folded-hidden')).toBe(false);

    // expandAll 恢复全部展开
    controller.expandAll(view);
    expect(controller.getFoldedIds()).toEqual([]);
    expect(container.querySelectorAll('.sm-folded-hidden')).toHaveLength(0);
    expect(container.querySelectorAll('.sm-is-folded')).toHaveLength(0);

    view.destroy();
    container.remove();
  });

  it('仅为包含嵌套子列表的 list_item 渲染折叠按钮，折叠后隐藏子列表', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const { plugin, controller } = createFoldingPlugin();
    const view = new EditorView(container, {
      state: EditorState.create({
        doc: createNestedListDoc(),
        plugins: [plugin],
      }),
    });

    const toggles = container.querySelectorAll<HTMLButtonElement>('.sm-fold-toggle');
    expect(toggles).toHaveLength(1);
    const listFoldId = toggles[0].dataset.foldId!;
    expect(listFoldId.startsWith('li:')).toBe(true);

    controller.toggleAt(view, listFoldId);
    expect(controller.getFoldedIds()).toEqual([listFoldId]);

    const nestedList = container.querySelector('ul ul');
    expect(nestedList?.classList.contains('sm-folded-hidden')).toBe(true);

    controller.toggleAt(view, listFoldId);
    expect(controller.getFoldedIds()).toEqual([]);
    expect(container.querySelector('ul ul')?.classList.contains('sm-folded-hidden')).toBe(false);

    view.destroy();
    container.remove();
  });
});

describe('createTableControlsPlugin 表格悬浮操作条', () => {
  it('光标进入表格时显示操作条、离开时隐藏，并支持整列对齐更新与增删行列', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const view = new EditorView(container, {
      state: EditorState.create({
        doc: createTableWithParagraphDoc(),
        plugins: [...createTablePlugins(), createTableControlsPlugin(container)],
      }),
    });

    const controls = container.querySelector<HTMLElement>('.sm-table-controls');
    expect(controls).not.toBeNull();

    // 初始光标在表格外段落内，操作条隐藏
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    expect(controls!.hidden).toBe(true);
    expect(controls!.dataset.visible).toBe('false');

    // 找到表格中第一个单元格 A1 的位置（第 2 行第 1 列）
    let firstColCellPos = -1;
    view.state.doc.descendants((node, pos) => {
      if (node.type.name === 'table_cell' && node.textContent === 'A1') {
        firstColCellPos = pos + 2;
        return false;
      }
      return true;
    });
    expect(firstColCellPos).toBeGreaterThan(0);

    // 光标进入表格
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, firstColCellPos)));
    expect(controls!.hidden).toBe(false);
    expect(controls!.dataset.visible).toBe('true');

    // 点击 Align C，第 1 列所有单元格 align 应更新为 center，第 2 列保持 null
    const alignCenterBtn = controls!.querySelector<HTMLButtonElement>('[data-action="align-center"]')!;
    alignCenterBtn.click();

    const tableNode = view.state.doc.child(1);
    for (let r = 0; r < tableNode.childCount; r += 1) {
      const row = tableNode.child(r);
      expect(row.child(0).attrs.align).toBe('center');
      expect(row.child(1).attrs.align).toBeNull();
    }

    // 点击 Align R 更新为 right
    const alignRightBtn = controls!.querySelector<HTMLButtonElement>('[data-action="align-right"]')!;
    alignRightBtn.click();
    const tableAfterRight = view.state.doc.child(1);
    for (let r = 0; r < tableAfterRight.childCount; r += 1) {
      expect(tableAfterRight.child(r).child(0).attrs.align).toBe('right');
    }

    // 点击 +Row↓ 增加一行
    const addRowAfterBtn = controls!.querySelector<HTMLButtonElement>('[data-action="add-row-after"]')!;
    addRowAfterBtn.click();
    expect(view.state.doc.child(1).childCount).toBe(4);

    // 光标离开表格回到首段，操作条隐藏
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    expect(controls!.hidden).toBe(true);
    expect(controls!.dataset.visible).toBe('false');

    view.destroy();
    container.remove();
  });
});

describe('createInlineBubblePlugin 链接与图片编辑气泡', () => {
  it('选区在链接内时弹出气泡，支持校验并应用 href/title、打开链接与移除链接', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const onOpenLink = vi.fn();
    const linkMark = markdownSchema.marks.link.create({
      href: 'https://example.com/old',
      title: 'Old Title',
    });
    const doc = markdownSchema.nodes.doc.create(null, [
      markdownSchema.nodes.paragraph.create(null, [
        markdownSchema.text('Visit '),
        markdownSchema.text('Docs', [linkMark]),
        markdownSchema.text(' now'),
      ]),
    ]);

    const view = new EditorView(container, {
      state: EditorState.create({
        doc,
        plugins: [createInlineBubblePlugin(container, { onOpenLink })],
      }),
    });

    const bubble = container.querySelector<HTMLElement>('.sm-inline-bubble')!;
    expect(bubble).not.toBeNull();

    // 光标在普通文本内，气泡隐藏
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
    expect(bubble.hidden).toBe(true);

    // 光标进入 "Docs" 链接内（pos 9）
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 9)));
    expect(bubble.hidden).toBe(false);
    expect(bubble.dataset.mode).toBe('link');

    const hrefInput = bubble.querySelector<HTMLInputElement>('[data-field="href"]')!;
    const titleInput = bubble.querySelector<HTMLInputElement>('[data-field="title"]')!;
    const applyBtn = bubble.querySelector<HTMLButtonElement>('[data-panel="link"] [data-action="apply"]')!;
    const openBtn = bubble.querySelector<HTMLButtonElement>('[data-action="open"]')!;
    const unlinkBtn = bubble.querySelector<HTMLButtonElement>('[data-action="unlink"]')!;

    expect(hrefInput.value).toBe('https://example.com/old');
    expect(titleInput.value).toBe('Old Title');

    // 非法 javascript: 协议应被 sanitizeHref 拦截，不修改文档
    hrefInput.value = 'javascript:alert(1)';
    applyBtn.click();
    expect(hrefInput.dataset.invalid).toBe('true');
    const unchangedMark = view.state.doc.nodeAt(8)?.marks.find((m) => m.type.name === 'link');
    expect(unchangedMark?.attrs.href).toBe('https://example.com/old');

    // 输入合法链接并按 Enter 应用
    hrefInput.value = 'https://example.com/new';
    titleInput.value = 'New Title';
    hrefInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    const updatedMark = view.state.doc.nodeAt(8)?.marks.find((m) => m.type.name === 'link');
    expect(updatedMark?.attrs.href).toBe('https://example.com/new');
    expect(updatedMark?.attrs.title).toBe('New Title');

    // 点击「打开」触发 onOpenLink
    openBtn.click();
    expect(onOpenLink).toHaveBeenCalledWith('https://example.com/new');

    // 点击「移除链接」清除 link mark 并隐藏气泡
    unlinkBtn.click();
    const afterUnlink = view.state.doc.nodeAt(8)?.marks.find((m) => m.type.name === 'link');
    expect(afterUnlink).toBeUndefined();
    expect(bubble.hidden).toBe(true);

    view.destroy();
    container.remove();
  });

  it('选中图片节点时弹出图片气泡，支持修改 src/alt、Esc 隐藏与删除图片', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const { doc, paragraph, image } = markdownSchema.nodes;
    const documentNode = doc.create(null, [
      paragraph.create(null, [
        markdownSchema.text('Before '),
        image.create({ src: './images/old.png', alt: 'Old Alt' }),
      ]),
    ]);

    const view = new EditorView(container, {
      state: EditorState.create({
        doc: documentNode,
        plugins: [createInlineBubblePlugin(container, { onOpenLink: vi.fn() })],
      }),
    });

    const bubble = container.querySelector<HTMLElement>('.sm-inline-bubble')!;
    let imagePos = -1;
    view.state.doc.descendants((node, pos) => {
      if (node.type.name === 'image') {
        imagePos = pos;
        return false;
      }
      return true;
    });
    expect(imagePos).toBeGreaterThan(0);

    // 选中 image 节点
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, imagePos)));
    expect(bubble.hidden).toBe(false);
    expect(bubble.dataset.mode).toBe('image');

    const srcInput = bubble.querySelector<HTMLInputElement>('[data-field="src"]')!;
    const altInput = bubble.querySelector<HTMLInputElement>('[data-field="alt"]')!;
    const applyBtn = bubble.querySelector<HTMLButtonElement>('[data-panel="image"] [data-action="apply"]')!;
    const deleteBtn = bubble.querySelector<HTMLButtonElement>('[data-action="delete-image"]')!;

    expect(srcInput.value).toBe('./images/old.png');
    expect(altInput.value).toBe('Old Alt');

    // 修改 src 与 alt 并应用
    srcInput.value = './images/updated.png';
    altInput.value = 'Updated Alt';
    applyBtn.click();

    const updatedImage = view.state.doc.nodeAt(imagePos);
    expect(updatedImage?.type.name).toBe('image');
    expect(updatedImage?.attrs.src).toBe('./images/updated.png');
    expect(updatedImage?.attrs.alt).toBe('Updated Alt');

    // 按 Esc 隐藏气泡
    srcInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(bubble.hidden).toBe(true);

    // 离开后重新选中图片，再次弹出并删除图片
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, imagePos)));
    expect(bubble.hidden).toBe(false);

    deleteBtn.click();
    let hasImage = false;
    view.state.doc.descendants((node) => {
      if (node.type.name === 'image') {
        hasImage = true;
      }
      return true;
    });
    expect(hasImage).toBe(false);
    expect(bubble.hidden).toBe(true);

    view.destroy();
    container.remove();
  });
});
