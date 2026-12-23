import type { Theme } from '../shared/types.ts';

export function applyTheme(theme: Theme) {
  try { localStorage.setItem('theme', theme); } catch { /* storage blocked */ }
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
