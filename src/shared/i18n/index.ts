import { en } from './locales/en';
import { zhCn } from './locales/zh-cn';
import type { MessageKey, PartialMessageBundle } from './types';

export type { MessageBundle, MessageKey, PartialMessageBundle } from './types';

const DEFAULT_LOCALE = 'en';

const registry = new Map<string, PartialMessageBundle>([
  ['en', en],
  ['zh-cn', zhCn],
]);

let currentLocale = DEFAULT_LOCALE;

function normalizeLocaleTag(raw?: string): string {
  return (raw ?? '').trim().toLowerCase().replace(/_/g, '-');
}

export function registerLocale(locale: string, bundle: PartialMessageBundle): void {
  const normalized = normalizeLocaleTag(locale);
  if (!normalized) {
    return;
  }
  const existing = registry.get(normalized) ?? {};
  registry.set(normalized, { ...existing, ...bundle });
}

export function resolveLocale(rawLocale?: string): string {
  const normalized = normalizeLocaleTag(rawLocale);
  if (!normalized) {
    return DEFAULT_LOCALE;
  }
  if (registry.has(normalized)) {
    return normalized;
  }
  // Map Simplified Chinese variants (zh, zh-hans, zh-sg) to zh-cn
  if (normalized === 'zh' || normalized.startsWith('zh-hans') || normalized === 'zh-sg') {
    return 'zh-cn';
  }
  const baseLang = normalized.split('-')[0];
  if (registry.has(baseLang)) {
    return baseLang;
  }
  if (baseLang === 'zh') {
    return 'zh-cn';
  }
  return DEFAULT_LOCALE;
}

export function setLocale(rawLocale?: string): string {
  currentLocale = resolveLocale(rawLocale);
  return currentLocale;
}

export function getLocale(): string {
  return currentLocale;
}

export function getSupportedLocales(): string[] {
  return Array.from(registry.keys());
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const activeBundle = registry.get(currentLocale);
  const template = activeBundle?.[key] ?? en[key] ?? key;
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
    name in params ? String(params[name]) : `{${name}}`,
  );
}
