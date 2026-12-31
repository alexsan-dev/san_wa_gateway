'use client';

import { useI18n } from '../../i18n/i18n-context';

export function LandingNarrative({ activeIdx }: { readonly activeIdx: number }) {
  const { t } = useI18n();
  const n = t.landingSections.narrative;
  const d = t.landingSections.drivers;
  const apps = t.landing.ticket.apps;
  const activeApp = apps[activeIdx] ?? apps[0];

  return (
    <section id="story" className="kiosk-section">
      <div className="kiosk-container space-y-10">
        {activeApp ? (
          <div className="kiosk-inspector" aria-live="polite">
            <div>
              <strong>
                {t.landing.ticket.inspectorPrefix} {activeApp.num} — {activeApp.label}
              </strong>
              <p className="mt-1 text-xs">{activeApp.note}</p>
            </div>
            <div className="kiosk-inspector-meta">
              <span>{activeApp.keyPrefix}</span>
              <span>{activeApp.quota}</span>
              <span>{activeApp.webhook}</span>
            </div>
          </div>
        ) : null}

        <div className="kiosk-section-split">
          <div>
            <h2 className="kiosk-sec-heading">{n.heading}</h2>
            <p className="kiosk-sec-intro">{n.intro}</p>
          </div>
          <div className="kiosk-story-grid">
            {n.chapters.map((chapter) => (
              <article key={chapter.tag} className="kiosk-story-cell">
                <h3 className="kiosk-story-title">{chapter.title}</h3>
                <p className="kiosk-story-body">{chapter.body}</p>
              </article>
            ))}
          </div>
        </div>

        <div className="kiosk-section-split">
          <div>
            <h2 className="kiosk-sec-heading">{d.heading}</h2>
            <p className="kiosk-sec-intro">{d.intro}</p>
          </div>
          <div className="kiosk-story-grid">
            <article className="kiosk-story-cell">
              <h3 className="kiosk-story-title">{d.activeName}</h3>
              <p className="kiosk-story-body">{d.activeDesc}</p>
              <div className="kiosk-story-meta">
                <span className="kiosk-story-tag">{d.activeLabel}</span>
              </div>
            </article>
            {d.roadmapItems.map((item) => (
              <article key={item.name} className="kiosk-story-cell">
                <h3 className="kiosk-story-title">{item.name}</h3>
                <p className="kiosk-story-body">{item.status}</p>
                <div className="kiosk-story-meta">
                  <span className="kiosk-story-tag">{d.roadmapLabel}</span>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
