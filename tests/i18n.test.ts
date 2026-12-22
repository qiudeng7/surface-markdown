import { afterEach, describe, expect, it } from 'vitest';
import {
  getLocale,
  getSupportedLocales,
  registerLocale,
  resolveLocale,
  setLocale,
  t,
} from '../src/shared/i18n';

describe('i18n 多语言架构与回退', () => {
  afterEach(() => {
    setLocale('en');
  });

  it('正确解析 BCP-47 语言标签并回退到英文', () => {
    expect(resolveLocale('zh-cn')).toBe('zh-cn');
    expect(resolveLocale('zh-CN')).toBe('zh-cn');
    expect(resolveLocale('zh-Hans')).toBe('zh-cn');
    expect(resolveLocale('en-US')).toBe('en');
    expect(resolveLocale('de-DE')).toBe('en');
    expect(resolveLocale('')).toBe('en');
  });

  it('切换中英文后正确返回翻译文案并支持参数插值', () => {
    setLocale('en');
    expect(getLocale()).toBe('en');
    expect(t('code.copy')).toBe('Copy');
    expect(t('host.exportedPng', { file: 'demo.png' })).toBe('Exported PNG to demo.png');

    setLocale('zh-CN');
    expect(getLocale()).toBe('zh-cn');
    expect(t('code.copy')).toBe('复制');
    expect(t('slash.table.label')).toBe('表格');
    expect(t('host.exportedPng', { file: 'demo.png' })).toBe('已导出 PNG 至 demo.png');
  });

  it('支持通过 registerLocale 动态横向扩展新语言并自动回退未翻译键', () => {
    registerLocale('ja', { 'code.copy': 'コピー' });
    expect(getSupportedLocales()).toContain('ja');

    setLocale('ja-JP');
    expect(getLocale()).toBe('ja');
    expect(t('code.copy')).toBe('コピー');
    // 未提供翻译的键自动回退至英文
    expect(t('code.delete')).toBe('Delete');
  });
});
