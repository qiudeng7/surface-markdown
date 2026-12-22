import { t } from '../../shared/i18n';
import { SUPPORTED_LANGUAGES, normalizeMonacoLanguage } from './monacoPool';

export interface LangPickerOptions {
  anchor: HTMLElement;
  currentLanguage: string;
  onSelect: (language: string) => void;
  onClose?: () => void;
}

export interface LangPickerHandle {
  close(): void;
}

export function openLangPicker(options: LangPickerOptions): LangPickerHandle {
  const { anchor, onSelect, onClose } = options;
  const currentLang = normalizeMonacoLanguage(options.currentLanguage);
  const allLangs = SUPPORTED_LANGUAGES.includes(currentLang as (typeof SUPPORTED_LANGUAGES)[number])
    ? [...SUPPORTED_LANGUAGES]
    : [currentLang, ...SUPPORTED_LANGUAGES];

  const popover = document.createElement('div');
  popover.className = 'sm-code-lang-popover';
  popover.setAttribute('role', 'listbox');

  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.className = 'sm-code-lang-search';
  searchInput.placeholder = t('code.filterLanguage');

  const listEl = document.createElement('div');
  listEl.className = 'sm-code-lang-list';

  let filtered = allLangs;
  let activeIndex = Math.max(0, filtered.indexOf(currentLang));
  let closed = false;

  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    popover.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', handleOutsidePointerDown, true);
    window.removeEventListener('scroll', handleWindowScroll, true);
    onClose?.();
  };

  const handleOutsidePointerDown = (event: MouseEvent): void => {
    const target = event.target as Node | null;
    if (target && !popover.contains(target) && !anchor.contains(target)) {
      close();
    }
  };

  const handleWindowScroll = (event: Event): void => {
    // Allow scrolling inside the language list popover itself without closing
    if (event.target instanceof Node && popover.contains(event.target)) {
      return;
    }
    close();
  };

  const renderList = (): void => {
    listEl.innerHTML = '';
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'sm-code-lang-empty';
        empty.textContent = t('code.noLanguageMatch');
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
        onSelect(lang);
        close();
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
      close();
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
        onSelect(chosen);
      }
      close();
    }
  });

  popover.append(searchInput, listEl);
  document.body.appendChild(popover);

  const rect = anchor.getBoundingClientRect();
  const maxLeft = Math.max(8, window.innerWidth - 200);
  popover.style.left = `${Math.min(rect.left, maxLeft)}px`;
  popover.style.top = `${rect.bottom + 4}px`;

  anchor.setAttribute('aria-expanded', 'true');
  renderList();
  searchInput.focus();

  document.addEventListener('mousedown', handleOutsidePointerDown, true);
  window.addEventListener('scroll', handleWindowScroll, true);

  return { close };
}
