'use client';

import Link from 'next/link';
import { useI18n } from '../../i18n/i18n-context';

const REPO_URL = 'https://github.com/alexsan-dev/san_wa_gateway';

export function LandingFooter() {
  const { t } = useI18n();
  const f = t.landingSections.footer;

  return (
    <footer className="kiosk-footer">
      <div className="kiosk-container space-y-5">
        <div className="kiosk-footer-inner">
          <div>
            <p className="kiosk-wordmark">{t.landing.brandTitle}</p>
            <p className="mt-2 text-xs">{f.tagline}</p>
          </div>
          <div className="kiosk-footer-links">
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
              {f.links.github}
            </a>
            <a
              href={`${REPO_URL}/blob/main/docs/INSTALL.md`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {f.links.docs}
            </a>
            <a
              href={`${REPO_URL}/blob/main/packages/contracts/openapi.yaml`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {f.links.openapi}
            </a>
            <a
              href={`${REPO_URL}/blob/main/docs/TROUBLESHOOTING.md`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {f.links.troubleshooting}
            </a>
            <Link href="/login">{f.links.console}</Link>
          </div>
        </div>
        <p className="max-w-5xl text-xs">{f.disclaimer}</p>
      </div>
    </footer>
  );
}
