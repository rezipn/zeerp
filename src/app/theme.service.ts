import { Injectable, signal } from '@angular/core';

export type Theme = 'dark' | 'light';

/**
 * Tema terang/gelap zeerp.
 * Pilihan disimpan di localStorage ('zeerp-theme') dan diterapkan sebagai
 * atribut data-theme di <html>. Variabel warnanya ada di styles.scss.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  theme = signal<Theme>(
    (localStorage.getItem('zeerp-theme') as Theme | null) ?? 'dark',
  );

  constructor() {
    this.apply();
  }

  toggle() {
    this.theme.update((t) => (t === 'dark' ? 'light' : 'dark'));
    this.apply();
  }

  private apply() {
    document.documentElement.setAttribute('data-theme', this.theme());
    localStorage.setItem('zeerp-theme', this.theme());
  }
}
