'use client';

import { useState } from 'react';
import { useI18n } from '../../i18n/i18n-context';

export function LandingInstall() {
  const { t } = useI18n();
  const s = t.landingSections.install;
  const [tab, setTab] = useState<'npx' | 'clone'>('npx');
  const [copied, setCopied] = useState(false);

  const snippet = tab === 'npx' ? s.npxSnippet : s.cloneSnippet;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section id="install" className="kiosk-section">
      <div className="kiosk-container">
        <hr className="kiosk-thick-rule" />
        <div className="pt-6 space-y-5">
          <div>
            <h2 className="kiosk-sec-heading">{s.heading}</h2>
            <p className="kiosk-sec-intro max-w-3xl">{s.intro}</p>
          </div>

          <div className="kiosk-ops-grid">
            <div>
              <div className="kiosk-tab-bar" role="tablist" aria-label={s.heading}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'npx'}
                  onClick={() => {
                    setTab('npx');
                    setCopied(false);
                  }}
                  className="kiosk-tab-btn"
                >
                  {s.tabNpx}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'clone'}
                  onClick={() => {
                    setTab('clone');
                    setCopied(false);
                  }}
                  className="kiosk-tab-btn"
                >
                  {s.tabClone}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="kiosk-tab-btn"
                >
                  {copied ? s.copiedSnippet : s.copySnippet}
                </button>
              </div>
              <div className="kiosk-code-panel kiosk-scroll">
                <pre>
                  <code>{snippet}</code>
                </pre>
              </div>
            </div>

            <div>
              <div className="kiosk-tab-bar">
                <span className="kiosk-story-tag">{s.opsHeading}</span>
              </div>
              <div className="kiosk-code-panel kiosk-scroll">
                <pre>
                  <code>{s.opsSnippet}</code>
                </pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
