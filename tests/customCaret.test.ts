import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { markdownSchema } from '../src/web/core/schema';
import { createCustomCaretPlugin, resolveCaretWidthPx } from '../src/web/shell/customCaret';

describe('customCaret 跟随 VSCode 光标设置', () => {
  it('按 VSCode cursorWidth 与 cursorStyle 计算光标像素宽度', () => {
    expect(
      resolveCaretWidthPx({
        width: 0,
        style: 'line',
        blinking: 'blink',
        smoothCaretAnimation: 'off',
      }, 1),
    ).toBe(2);

    expect(
      resolveCaretWidthPx({
        width: 0,
        style: 'line',
        blinking: 'blink',
        smoothCaretAnimation: 'off',
      }, 2),
    ).toBe(1);

    expect(
      resolveCaretWidthPx({
        width: 3,
        style: 'line',
        blinking: 'smooth',
        smoothCaretAnimation: 'on',
      }, 2),
    ).toBe(3);

    expect(
      resolveCaretWidthPx({
        width: 4,
        style: 'line-thin',
        blinking: 'solid',
        smoothCaretAnimation: 'off',
      }, 1),
    ).toBe(1);
  });

  it('挂载自绘光标并响应配置热更新与 IME 合成态隐藏', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const caretHandle = createCustomCaretPlugin(container, {
      width: 2,
      style: 'line',
      blinking: 'smooth',
      smoothCaretAnimation: 'on',
    });

    const { doc, paragraph } = markdownSchema.nodes;
    const view = new EditorView(container, {
      state: EditorState.create({
        doc: doc.create(null, [paragraph.create(null, markdownSchema.text('Hello cursor'))]),
        plugins: [caretHandle.plugin],
      }),
    });

    const caretEl = container.querySelector<HTMLElement>('.sm-custom-caret')!;
    expect(caretEl).not.toBeNull();
    expect(caretEl.dataset.style).toBe('line');
    expect(caretEl.dataset.blinking).toBe('smooth');
    expect(caretEl.dataset.smooth).toBe('true');
    expect(caretEl.style.getPropertyValue('--sm-caret-width')).toBe('2px');

    caretHandle.updateConfig({
      width: 3,
      style: 'block',
      blinking: 'solid',
      smoothCaretAnimation: 'off',
    });

    expect(caretEl.dataset.style).toBe('block');
    expect(caretEl.dataset.blinking).toBe('solid');
    expect(caretEl.dataset.smooth).toBe('false');
    expect(caretEl.style.getPropertyValue('--sm-caret-width')).toBe('3px');

    // 中文 IME 合成态隐藏自绘光标并恢复原生光标
    view.dom.dispatchEvent(new Event('compositionstart'));
    expect(caretEl.hidden).toBe(true);
    expect(view.dom.classList.contains('sm-has-custom-caret')).toBe(false);

    view.destroy();
    container.remove();
  });
});
