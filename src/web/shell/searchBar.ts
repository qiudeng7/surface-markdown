import {
  SearchQuery,
  findNext,
  findPrev,
  replaceAll,
  replaceNext,
  search,
  setSearchState,
} from 'prosemirror-search';
import type { EditorState, Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { t } from '../../shared/i18n';

export interface SearchBarHandle {
  open(withReplace?: boolean): void;
  close(): void;
  isOpen(): boolean;
  refreshLabels(): void;
  dispose(): void;
}

const MAX_MATCH_SCAN = 5000;

export function createSearchPlugin(): Plugin {
  return search();
}

function collectMatchPositions(
  state: EditorState,
  query: SearchQuery,
): { total: number; activeIndex: number } {
  if (!query.valid) {
    return { total: 0, activeIndex: 0 };
  }

  const docSize = state.doc.content.size;
  const selFrom = state.selection.from;
  const selTo = state.selection.to;

  let pos = 0;
  let total = 0;
  let activeIndex = 0;

  while (pos <= docSize && total < MAX_MATCH_SCAN) {
    const match = query.findNext(state, pos, docSize);
    if (!match) {
      break;
    }

    total += 1;
    if (activeIndex === 0 && match.from === selFrom && match.to === selTo) {
      activeIndex = total;
    }

    const nextPos = Math.max(match.to, match.from + 1);
    if (nextPos <= pos) {
      break;
    }
    pos = nextPos;
  }

  return { total, activeIndex };
}

export function createSearchBar(
  container: HTMLElement,
  getView: () => EditorView | null,
): SearchBarHandle {
  let open = false;
  let replaceVisible = false;
  let caseSensitive = false;
  let regexp = false;

  const root = document.createElement('div');
  root.className = 'sm-search-bar';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Find and Replace');
  root.hidden = true;

  // Main layout: left toggle chevron + right rows column
  const toggleReplaceBtn = document.createElement('button');
  toggleReplaceBtn.type = 'button';
  toggleReplaceBtn.className = 'sm-search-btn sm-search-toggle-replace';
  toggleReplaceBtn.dataset.action = 'toggle-replace';
  toggleReplaceBtn.setAttribute('aria-expanded', 'false');
  toggleReplaceBtn.textContent = '▸';

  const rowsWrap = document.createElement('div');
  rowsWrap.className = 'sm-search-rows';

  // Find row
  const findRow = document.createElement('div');
  findRow.className = 'sm-search-row';

  const inputGroup = document.createElement('div');
  inputGroup.className = 'sm-search-input-group';

  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.className = 'sm-search-input';
  searchInput.dataset.role = 'search-input';

  const caseBtn = document.createElement('button');
  caseBtn.type = 'button';
  caseBtn.className = 'sm-search-opt-btn';
  caseBtn.dataset.option = 'case-sensitive';
  caseBtn.setAttribute('aria-pressed', 'false');
  caseBtn.textContent = 'Aa';

  const regexBtn = document.createElement('button');
  regexBtn.type = 'button';
  regexBtn.className = 'sm-search-opt-btn';
  regexBtn.dataset.option = 'regexp';
  regexBtn.setAttribute('aria-pressed', 'false');
  regexBtn.textContent = '.*';

  inputGroup.append(searchInput, caseBtn, regexBtn);

  const countEl = document.createElement('span');
  countEl.className = 'sm-search-count';
  countEl.dataset.role = 'match-count';
  countEl.textContent = '';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'sm-search-btn';
  prevBtn.dataset.action = 'prev';
  prevBtn.textContent = '↑';

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'sm-search-btn';
  nextBtn.dataset.action = 'next';
  nextBtn.textContent = '↓';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sm-search-btn';
  closeBtn.dataset.action = 'close';
  closeBtn.textContent = '×';

  findRow.append(inputGroup, countEl, prevBtn, nextBtn, closeBtn);

  // Replace row
  const replaceRow = document.createElement('div');
  replaceRow.className = 'sm-search-row sm-search-replace-row';
  replaceRow.hidden = true;

  const replaceInput = document.createElement('input');
  replaceInput.type = 'text';
  replaceInput.className = 'sm-search-input sm-search-replace-input';
  replaceInput.dataset.role = 'replace-input';

  const replaceBtn = document.createElement('button');
  replaceBtn.type = 'button';
  replaceBtn.className = 'sm-search-btn sm-search-text-btn';
  replaceBtn.dataset.action = 'replace';

  const replaceAllBtn = document.createElement('button');
  replaceAllBtn.type = 'button';
  replaceAllBtn.className = 'sm-search-btn sm-search-text-btn';
  replaceAllBtn.dataset.action = 'replace-all';

  replaceRow.append(replaceInput, replaceBtn, replaceAllBtn);

  rowsWrap.append(findRow, replaceRow);
  root.append(toggleReplaceBtn, rowsWrap);
  container.appendChild(root);

  const applyLabels = (): void => {
    toggleReplaceBtn.title = t('search.toggleReplace');
    toggleReplaceBtn.setAttribute('aria-label', t('search.toggleReplace'));
    searchInput.placeholder = t('search.findPlaceholder');
    searchInput.setAttribute('aria-label', t('search.findPlaceholder'));
    caseBtn.title = t('search.matchCase');
    regexBtn.title = t('search.useRegex');
    prevBtn.title = t('search.prevMatch');
    prevBtn.setAttribute('aria-label', t('search.prevMatch'));
    nextBtn.title = t('search.nextMatch');
    nextBtn.setAttribute('aria-label', t('search.nextMatch'));
    closeBtn.title = t('search.close');
    closeBtn.setAttribute('aria-label', t('search.close'));
    replaceInput.placeholder = t('search.replacePlaceholder');
    replaceInput.setAttribute('aria-label', t('search.replacePlaceholder'));
    replaceBtn.title = t('search.replace');
    replaceBtn.textContent = t('search.replace');
    replaceAllBtn.title = t('search.replaceAll');
    replaceAllBtn.textContent = t('search.replaceAll');
  };
  applyLabels();

  const buildQuery = (): SearchQuery =>
    new SearchQuery({
      search: searchInput.value,
      replace: replaceInput.value,
      caseSensitive,
      regexp,
      literal: !regexp,
    });

  const refreshCount = (query: SearchQuery): void => {
    const view = getView();
    const raw = searchInput.value;

    if (!raw) {
      countEl.textContent = '';
      countEl.dataset.empty = 'false';
      searchInput.removeAttribute('aria-invalid');
      inputGroup.dataset.invalid = 'false';
      return;
    }

    if (!query.valid) {
      countEl.textContent = t('search.noResults');
      countEl.dataset.empty = 'true';
      searchInput.setAttribute('aria-invalid', 'true');
      inputGroup.dataset.invalid = 'true';
      return;
    }

    searchInput.removeAttribute('aria-invalid');
    inputGroup.dataset.invalid = 'false';

    if (!view) {
      countEl.textContent = t('search.noResults');
      countEl.dataset.empty = 'true';
      return;
    }

    const { total, activeIndex } = collectMatchPositions(view.state, query);
    if (total === 0) {
      countEl.textContent = t('search.noResults');
      countEl.dataset.empty = 'true';
    } else {
      countEl.textContent = `${activeIndex} / ${total}`;
      countEl.dataset.empty = 'false';
    }
  };

  const syncQueryToView = (): SearchQuery => {
    const query = buildQuery();
    const view = getView();
    if (view) {
      const tr = setSearchState(view.state.tr, query);
      view.dispatch(tr);
    }
    refreshCount(query);
    return query;
  };

  const setReplaceVisible = (visible: boolean): void => {
    replaceVisible = visible;
    replaceRow.hidden = !visible;
    toggleReplaceBtn.setAttribute('aria-expanded', String(visible));
    toggleReplaceBtn.textContent = visible ? '▾' : '▸';
  };

  const scrollActiveMatchIntoView = (view: EditorView): void => {
    const activeEl = view.dom.querySelector<HTMLElement>('.ProseMirror-active-search-match');
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ behavior: 'instant', block: 'center' });
      return;
    }
    try {
      const domInfo = view.domAtPos(view.state.selection.from);
      const el =
        domInfo.node instanceof HTMLElement ? domInfo.node : domInfo.node.parentElement;
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'instant', block: 'center' });
      }
    } catch {
      // Ignore fallback scroll error in headless environments
    }
  };

  const runFindNext = (): void => {
    const view = getView();
    if (!view) return;
    const query = syncQueryToView();
    if (!query.valid) return;
    findNext(view.state, view.dispatch);
    refreshCount(query);
    scrollActiveMatchIntoView(view);
  };

  const runFindPrev = (): void => {
    const view = getView();
    if (!view) return;
    const query = syncQueryToView();
    if (!query.valid) return;
    findPrev(view.state, view.dispatch);
    refreshCount(query);
    scrollActiveMatchIntoView(view);
  };

  const runReplaceNext = (): void => {
    const view = getView();
    if (!view) return;
    const query = syncQueryToView();
    if (!query.valid) return;
    replaceNext(view.state, view.dispatch);
    refreshCount(query);
  };

  const runReplaceAll = (): void => {
    const view = getView();
    if (!view) return;
    const query = syncQueryToView();
    if (!query.valid) return;
    replaceAll(view.state, view.dispatch);
    refreshCount(query);
  };

  const openBar = (withReplace?: boolean): void => {
    open = true;
    root.hidden = false;
    root.dataset.open = 'true';

    if (typeof withReplace === 'boolean') {
      setReplaceVisible(withReplace);
    }

    const view = getView();
    if (view && !view.state.selection.empty) {
      const selectedText = view.state.doc.textBetween(
        view.state.selection.from,
        view.state.selection.to,
        '\n',
      );
      if (selectedText && !selectedText.includes('\n')) {
        searchInput.value = selectedText;
      }
    }

    syncQueryToView();
    searchInput.focus();
    searchInput.select();
  };

  const closeBar = (): void => {
    if (!open) return;
    open = false;
    root.hidden = true;
    root.dataset.open = 'false';

    const view = getView();
    if (view) {
      const emptyQuery = new SearchQuery({ search: '' });
      view.dispatch(setSearchState(view.state.tr, emptyQuery));
      view.focus();
    }
  };

  const handleToggleReplace = (): void => {
    setReplaceVisible(!replaceVisible);
    if (replaceVisible) {
      replaceInput.focus();
    } else {
      searchInput.focus();
    }
  };

  const handleSearchInput = (): void => {
    const view = getView();
    const query = syncQueryToView();
    if (!view || !query.valid) {
      return;
    }
    const { total, activeIndex } = collectMatchPositions(view.state, query);
    if (total > 0 && activeIndex === 0) {
      findNext(view.state, view.dispatch);
      refreshCount(query);
    }
    if (total > 0) {
      scrollActiveMatchIntoView(view);
    }
  };

  const handleReplaceInput = (): void => {
    syncQueryToView();
  };

  const handleCaseToggle = (): void => {
    caseSensitive = !caseSensitive;
    caseBtn.setAttribute('aria-pressed', String(caseSensitive));
    caseBtn.dataset.active = String(caseSensitive);
    syncQueryToView();
  };

  const handleRegexToggle = (): void => {
    regexp = !regexp;
    regexBtn.setAttribute('aria-pressed', String(regexp));
    regexBtn.dataset.active = String(regexp);
    syncQueryToView();
  };

  const handleSearchKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeBar();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        runFindPrev();
      } else {
        runFindNext();
      }
    }
  };

  const handleReplaceKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeBar();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey) {
        runFindPrev();
      } else {
        runReplaceNext();
      }
    }
  };

  const handleGlobalKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === 'f' && !event.shiftKey) {
      event.preventDefault();
      openBar(false);
    } else if (key === 'h' && !event.shiftKey) {
      event.preventDefault();
      openBar(true);
    }
  };

  toggleReplaceBtn.addEventListener('click', handleToggleReplace);
  searchInput.addEventListener('input', handleSearchInput);
  replaceInput.addEventListener('input', handleReplaceInput);
  searchInput.addEventListener('keydown', handleSearchKeyDown);
  replaceInput.addEventListener('keydown', handleReplaceKeyDown);
  caseBtn.addEventListener('click', handleCaseToggle);
  regexBtn.addEventListener('click', handleRegexToggle);
  prevBtn.addEventListener('click', runFindPrev);
  nextBtn.addEventListener('click', runFindNext);
  replaceBtn.addEventListener('click', runReplaceNext);
  replaceAllBtn.addEventListener('click', runReplaceAll);
  closeBtn.addEventListener('click', closeBar);
  window.addEventListener('keydown', handleGlobalKeyDown);

  return {
    open: openBar,
    close: closeBar,
    isOpen: () => open,
    refreshLabels: applyLabels,
    dispose(): void {
      toggleReplaceBtn.removeEventListener('click', handleToggleReplace);
      searchInput.removeEventListener('input', handleSearchInput);
      replaceInput.removeEventListener('input', handleReplaceInput);
      searchInput.removeEventListener('keydown', handleSearchKeyDown);
      replaceInput.removeEventListener('keydown', handleReplaceKeyDown);
      caseBtn.removeEventListener('click', handleCaseToggle);
      regexBtn.removeEventListener('click', handleRegexToggle);
      prevBtn.removeEventListener('click', runFindPrev);
      nextBtn.removeEventListener('click', runFindNext);
      replaceBtn.removeEventListener('click', runReplaceNext);
      replaceAllBtn.removeEventListener('click', runReplaceAll);
      closeBtn.removeEventListener('click', closeBar);
      window.removeEventListener('keydown', handleGlobalKeyDown);
      root.remove();
    },
  };
}
