'use client';

import { useI18n } from '../../i18n/i18n-context';

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const nextLocale = locale === 'en' ? 'fr' : 'en';

  return (
    <button
      type="button"
      onClick={() => setLocale(nextLocale)}
      aria-label={locale === 'en' ? t.common.language.switchToFr : t.common.language.switchToEn}
      className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-sm border border-border bg-surface-subtle px-3 font-mono text-xs font-semibold uppercase text-on-surface hover:border-border-focus focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus"
    >
      {locale.toUpperCase()}
    </button>
  );
}
