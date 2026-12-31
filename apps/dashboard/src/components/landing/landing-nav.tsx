'use client';

import Link from 'next/link';
import { useI18n } from '../../i18n/i18n-context';

export function LandingNav() {
  const { locale, setLocale, t } = useI18n();
  const nextLocale = locale === 'en' ? 'fr' : 'en';

  return (
    <header className="kiosk-header">
      <div className="kiosk-container kiosk-header-inner">
        <Link href="/" className="kiosk-brand">
          <img
            src="/assets/landing/header-brand-mark.png"
            alt={t.landing.brandMarkAlt}
            width={78}
            height={39}
            className="kiosk-brand-mark"
          />
          <span className="kiosk-wordmark">{t.landing.brandTitle}</span>
        </Link>

        <nav aria-label={t.landing.navAriaLabel} className="kiosk-nav">
          <a href="#story" className="kiosk-nav-link">
            {t.landing.nav.story}
          </a>
          <a href="#queues" className="kiosk-nav-link">
            {t.landing.nav.queues}
          </a>
          <a href="#compare" className="kiosk-nav-link">
            {t.landing.nav.compare}
          </a>
          <a href="#install" className="kiosk-nav-link">
            {t.landing.nav.install}
          </a>
          <button
            type="button"
            onClick={() => setLocale(nextLocale)}
            aria-label={
              locale === 'en' ? t.common.language.switchToFr : t.common.language.switchToEn
            }
            className="kiosk-lang-btn"
          >
            EN / FR
          </button>
          <Link href="/login" className="kiosk-signin-btn">
            {t.landing.signIn}
          </Link>
        </nav>
      </div>
    </header>
  );
}
