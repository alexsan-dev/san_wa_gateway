'use client';

import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';

const REPO_URL = 'https://github.com/alexsan-dev/san_wa_gateway';

export function LandingHero({
  activeIdx,
  onSelectApp,
}: {
  readonly activeIdx: number;
  readonly onSelectApp: (idx: number) => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(t.landing.hero.installCmd);
    } catch {
      // Clipboard API may be unavailable in restricted environments
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const apps = t.landing.ticket.apps;

  return (
    <section id="queues" className="kiosk-hero">
      <div className="kiosk-container">
        <h1 className="kiosk-display">
          <span className="kiosk-display-line">
            {t.landing.hero.line1Lead}{' '}
            <span className="kiosk-ink-red">{t.landing.hero.line1Accent}</span>
          </span>
          <span className="kiosk-display-line">
            {t.landing.hero.line2Lead}{' '}
            <span className="kiosk-ink-olive">{t.landing.hero.line2Accent}</span>
          </span>
        </h1>

        <p className="kiosk-subtitle">{t.landing.hero.subtitle}</p>

        <div className="kiosk-install-row">
          <div className="kiosk-cli-group">
            <code className="kiosk-cli-cmd kiosk-scroll">{t.landing.hero.installCmd}</code>
            <button
              type="button"
              onClick={() => void handleCopy()}
              data-copied={copied ? 'true' : 'false'}
              aria-label={t.landing.hero.copyAria}
              className="kiosk-copy-btn"
            >
              {copied ? t.landing.hero.copied : t.landing.hero.copy}
            </button>
          </div>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t.landing.hero.githubAria}
            className="kiosk-github-btn"
          >
            <span>{t.landing.hero.github}</span>
            <ExternalLink size={15} strokeWidth={2} aria-hidden="true" />
          </a>
        </div>

        <div
          className="kiosk-ticket-strip"
          role="region"
          aria-label={t.landing.ticket.stripAria}
        >
          <div className="kiosk-stub-stack">
            {apps.map((app, idx) => (
              <button
                key={app.num}
                type="button"
                data-active={activeIdx === idx ? 'true' : 'false'}
                aria-pressed={activeIdx === idx}
                onClick={() => onSelectApp(idx)}
                className="kiosk-stub"
              >
                <span className="kiosk-stub-num">{app.num}</span>
                <span className="kiosk-stub-label">{app.label}</span>
                <span className="kiosk-stub-mark" aria-hidden="true">
                  <span className="kiosk-dot" />
                  <span className="kiosk-tri" />
                  <span className="kiosk-bar" />
                </span>
              </button>
            ))}
          </div>

          <div className="kiosk-connector" aria-hidden="true">
            <svg
              viewBox="0 0 54 146"
              width="54"
              height="146"
              fill="none"
              className="kiosk-elbow-svg"
            >
              <circle cx="4" cy="22" r="3.5" fill="currentColor" />
              <circle cx="4" cy="73" r="3.5" fill="currentColor" />
              <circle cx="4" cy="124" r="3.5" fill="currentColor" />
              <path
                d="M4 22 H24 V66 H48 M4 73 H48 M4 124 H24 V80 H48"
                stroke="currentColor"
                strokeWidth="2"
              />
              <polygon points="46,68 54,73 46,78" fill="currentColor" />
            </svg>
          </div>

          <div className="kiosk-gate-card">
            <span className="kiosk-gate-title">{t.landing.ticket.fifoTitle}</span>
            <span className="kiosk-gate-meta">
              {t.landing.ticket.fifoMeta1}
              <br />
              {t.landing.ticket.fifoMeta2}
            </span>
          </div>

          <div className="kiosk-connector" aria-hidden="true">
            <span className="kiosk-arrow-line" />
          </div>

          <div className="kiosk-waha-card">
            <div className="kiosk-waha-ticks kiosk-waha-ticks-top" aria-hidden="true">
              <span className="kiosk-tick-dot" />
              <span className="kiosk-tick-dot" />
              <span className="kiosk-tick-dash" />
            </div>
            <span className="kiosk-waha-title">{t.landing.ticket.wahaTitle}</span>
            <span className="kiosk-active-pill">{t.landing.ticket.wahaStatus}</span>
            <div className="kiosk-waha-ticks kiosk-waha-ticks-bot" aria-hidden="true">
              <span className="kiosk-tick-dash" />
              <span className="kiosk-tick-dot" />
              <span className="kiosk-tick-dot" />
            </div>
          </div>

          <div className="kiosk-connector" aria-hidden="true">
            <span className="kiosk-arrow-line" />
          </div>

          <div className="kiosk-stamp-card">
            <img
              src="/assets/landing/ticket-463-stamp.png"
              alt={t.landing.ticket.breakerAlt}
              width={512}
              height={512}
              className="kiosk-stamp-img"
            />
            <div className="kiosk-stamp-text">
              <div className="kiosk-stamp-title">{t.landing.ticket.breakerTitle}</div>
              <div className="kiosk-stamp-sub">{t.landing.ticket.breakerSub}</div>
            </div>
          </div>

          <div className="kiosk-dashed-sep" aria-hidden="true" />

          <div className="kiosk-roadmap-box">
            <span className="kiosk-roadmap-title">{t.landing.ticket.baileysTitle}</span>
            <span className="kiosk-roadmap-tag">{t.landing.ticket.baileysTag}</span>
          </div>

          <div className="kiosk-roadmap-box kiosk-roadmap-box-perf">
            <span className="kiosk-roadmap-title">{t.landing.ticket.metaTitle}</span>
            <span className="kiosk-roadmap-tag">{t.landing.ticket.metaTag}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
