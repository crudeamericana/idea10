import type { ThemePreference } from './types';
import { APP_BRAND } from './brand';

export function applyThemePreference(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = pref === 'system' ? 'light dark' : pref;
  }
  try {
    if (pref === 'system') {
      localStorage.removeItem(APP_BRAND.themeStorageKey);
    } else {
      localStorage.setItem(APP_BRAND.themeStorageKey, pref);
    }
  } catch {
    // Ignore storage denial errors; meta tag is already updated.
  }
}

export function getResolvedColorScheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}
