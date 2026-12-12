'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';

export function ThemeToggle() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('san_theme') : null;
    if (saved === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
      setTheme('light');
    }
  }, []);

  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (next === 'light') {
      document.documentElement.setAttribute('data-theme', 'light');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    window.localStorage.setItem('san_theme', next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === 'dark' ? t.common.theme.toLight : t.common.theme.toDark}
      className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-border bg-surface-subtle px-3 text-xs font-medium text-on-surface hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
    >
      {theme === 'dark' ? t.common.theme.lightLabel : t.common.theme.darkLabel}
    </button>
  );
}
