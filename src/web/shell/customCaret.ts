import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { DEFAULT_CURSOR_CONFIG, type CursorConfig } from '../../shared/protocol';

const customCaretKey = new PluginKey('surface-markdown:custom-caret');

export interface CustomCaretHandle {
  plugin: Plugin;
  updateConfig(config: CursorConfig): void;
}

export function resolveCaretWidthPx(config: CursorConfig, devicePixelRatio = 1): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (config.style === 'line-thin') {
    return Number((1 / dpr).toFixed(2));
  }
  if (config.width > 0) {
    return Math.min(Math.max(Math.round(config.width), 1), 12);
  }
  // Match VSCode Monaco viewCursor.js: computeScreenAwareSize(window, 2)
  // 2 physical pixels on HiDPI screens (e.g. ~1px on 2x, ~1.33px on 1.5x, 2px on 1x)
  return Number(Math.max(1, 2 / dpr).toFixed(2));
}

export function createCustomCaretPlugin(
  container: HTMLElement,
  initialConfig: CursorConfig = DEFAULT_CURSOR_CONFIG,
): CustomCaretHandle {
  let config: CursorConfig = { ...DEFAULT_CURSOR_CONFIG, ...initialConfig };
  let activeCaretEl: HTMLDivElement | null = null;
  let activeView: EditorView | null = null;
  let scheduleReposition: (() => void) | null = null;

  const applyConfigToEl = (el: HTMLDivElement, cfg: CursorConfig): void => {
    el.dataset.style = cfg.style;
    el.dataset.blinking = cfg.blinking;
    el.dataset.smooth = cfg.smoothCaretAnimation === 'off' ? 'false' : 'true';
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    el.style.setProperty('--sm-caret-width', `${resolveCaretWidthPx(cfg, dpr)}px`);
  };

  const plugin = new Plugin({
    key: customCaretKey,
    view(editorView) {
      activeView = editorView;

      const caretEl = document.createElement('div');
      caretEl.className = 'sm-custom-caret';
      caretEl.setAttribute('aria-hidden', 'true');
      caretEl.hidden = true;
      applyConfigToEl(caretEl, config);
      container.appendChild(caretEl);
      activeCaretEl = caretEl;

      let composing = false;
      let focused = document.activeElement === editorView.dom || editorView.hasFocus();
      let rafId: number | null = null;
      let blinkResetTimer: ReturnType<typeof setTimeout> | null = null;

      const setNativeCaretHidden = (hidden: boolean): void => {
        editorView.dom.classList.toggle('sm-has-custom-caret', hidden);
      };

      const hideCaret = (): void => {
        caretEl.hidden = true;
        setNativeCaretHidden(false);
      };

      const pauseBlinkBriefly = (): void => {
        caretEl.classList.add('is-moving');
        if (blinkResetTimer !== null) {
          clearTimeout(blinkResetTimer);
        }
        blinkResetTimer = setTimeout(() => {
          blinkResetTimer = null;
          caretEl.classList.remove('is-moving');
        }, 420);
      };

      const reposition = (resetBlink = false): void => {
        if (!focused || composing) {
          hideCaret();
          return;
        }

        const { selection } = editorView.state;
        if (!(selection instanceof TextSelection)) {
          hideCaret();
          return;
        }

        // Do not render custom caret inside code_block (Monaco renders its own native VSCode caret)
        if (selection.$head.parent.type.name === 'code_block') {
          hideCaret();
          return;
        }

        let coords: { left: number; right: number; top: number; bottom: number };
        try {
          coords = editorView.coordsAtPos(selection.head);
        } catch {
          hideCaret();
          return;
        }

        const containerRect = container.getBoundingClientRect();
        const glyphHeight = Math.max(14, coords.bottom - coords.top);
        let lineHeight = glyphHeight;
        try {
          const domInfo = editorView.domAtPos(selection.head);
          const rawEl =
            domInfo.node instanceof HTMLElement ? domInfo.node : domInfo.node.parentElement;
          if (rawEl) {
            const computed = getComputedStyle(rawEl);
            const parsedLh = parseFloat(computed.lineHeight);
            if (Number.isFinite(parsedLh) && parsedLh > glyphHeight) {
              lineHeight = parsedLh;
            }
          }
        } catch {
          // Fall back to glyphHeight
        }
        const height = Math.round(lineHeight);
        const midY = (coords.top + coords.bottom) / 2;
        const left = coords.left - containerRect.left;
        const top = midY - height / 2 - containerRect.top;

        if (!Number.isFinite(left) || !Number.isFinite(top)) {
          hideCaret();
          return;
        }

        const isBlock = config.style === 'block' || config.style === 'block-outline';
        const isUnderline = config.style === 'underline' || config.style === 'underline-thin';

        if (isBlock || isUnderline) {
          // Estimate character width from current line height (~0.56em)
          caretEl.style.setProperty('--sm-caret-char-width', `${Math.max(8, Math.round(height * 0.56))}px`);
        }

        caretEl.style.height = `${height}px`;
        caretEl.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
        caretEl.hidden = false;
        setNativeCaretHidden(true);

        if (resetBlink) {
          pauseBlinkBriefly();
        }
      };

      const requestReposition = (resetBlink = false): void => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
        rafId = requestAnimationFrame(() => {
          rafId = null;
          reposition(resetBlink);
        });
      };

      scheduleReposition = () => requestReposition(false);

      const handleFocus = (): void => {
        focused = true;
        requestReposition(true);
      };

      const handleBlur = (): void => {
        focused = false;
        hideCaret();
      };

      const handleCompositionStart = (): void => {
        composing = true;
        hideCaret();
      };

      const handleCompositionEnd = (): void => {
        composing = false;
        requestReposition(true);
      };

      const handleResizeOrScroll = (): void => {
        if (focused && !composing) {
          requestReposition(false);
        }
      };

      editorView.dom.addEventListener('focus', handleFocus);
      editorView.dom.addEventListener('blur', handleBlur);
      editorView.dom.addEventListener('compositionstart', handleCompositionStart);
      editorView.dom.addEventListener('compositionend', handleCompositionEnd);
      window.addEventListener('resize', handleResizeOrScroll, { passive: true });
      window.addEventListener('scroll', handleResizeOrScroll, { passive: true });

      if (focused) {
        requestReposition(false);
      }

      return {
        update(view, prevState) {
          const selectionChanged = !view.state.selection.eq(prevState.selection);
          const docChanged = !view.state.doc.eq(prevState.doc);
          if (selectionChanged || docChanged) {
            requestReposition(true);
          }
        },
        destroy() {
          if (rafId !== null) {
            cancelAnimationFrame(rafId);
          }
          if (blinkResetTimer !== null) {
            clearTimeout(blinkResetTimer);
          }
          setNativeCaretHidden(false);
          editorView.dom.removeEventListener('focus', handleFocus);
          editorView.dom.removeEventListener('blur', handleBlur);
          editorView.dom.removeEventListener('compositionstart', handleCompositionStart);
          editorView.dom.removeEventListener('compositionend', handleCompositionEnd);
          window.removeEventListener('resize', handleResizeOrScroll);
          window.removeEventListener('scroll', handleResizeOrScroll);
          caretEl.remove();
          if (activeCaretEl === caretEl) {
            activeCaretEl = null;
          }
          if (activeView === editorView) {
            activeView = null;
            scheduleReposition = null;
          }
        },
      };
    },
  });

  return {
    plugin,
    updateConfig(nextConfig: CursorConfig): void {
      config = { ...DEFAULT_CURSOR_CONFIG, ...nextConfig };
      if (activeCaretEl) {
        applyConfigToEl(activeCaretEl, config);
      }
      if (activeView && scheduleReposition) {
        scheduleReposition();
      }
    },
  };
}
