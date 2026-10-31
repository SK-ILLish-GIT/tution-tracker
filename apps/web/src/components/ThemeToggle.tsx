'use client';

import { useEffect, useState } from 'react';
import styles from './ui.module.css';

type Theme = 'light' | 'dark' | 'system';

function apply(theme: Theme) {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('system');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('theme');
      if (saved === 'light' || saved === 'dark') setTheme(saved);
    } catch {
      // Storage can be blocked; the toggle still works for this visit.
    }
  }, []);

  function change(next: Theme) {
    setTheme(next);
    apply(next);
    try {
      if (next === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', next);
    } catch {
      // Ignore storage errors.
    }
  }

  return (
    <label className={styles.hint}>
      Theme{' '}
      <select
        value={theme}
        onChange={(e) => change(e.target.value as Theme)}
        className={styles.secondary}
        aria-label="Colour theme"
      >
        <option value="system">Device</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
