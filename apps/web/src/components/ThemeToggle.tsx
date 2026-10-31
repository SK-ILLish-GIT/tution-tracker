'use client';

import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import styles from './ui.module.css';

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <label className={styles.hint}>
      Theme{' '}
      <select
        value={mounted ? (theme ?? 'system') : 'system'}
        onChange={(e) => setTheme(e.target.value)}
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
