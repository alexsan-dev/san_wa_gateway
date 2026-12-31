'use client';

import { useI18n } from '../../i18n/i18n-context';

function toneClass(tone: string): string {
  if (tone === 'yes') return 'kiosk-cell-yes';
  if (tone === 'no') return 'kiosk-cell-no';
  return 'kiosk-cell-mid';
}

export function LandingComparison() {
  const { t } = useI18n();
  const c = t.landing.compare;

  return (
    <section id="compare" className="kiosk-section">
      <div className="kiosk-container">
        <hr className="kiosk-thick-rule" />
        <div className="kiosk-section-split pt-6">
          <div>
            <h2 className="kiosk-sec-heading">{c.heading}</h2>
            <p className="kiosk-sec-intro">{c.intro}</p>
          </div>

          <div className="kiosk-table-wrap kiosk-scroll">
            <table className="kiosk-table">
              <thead>
                <tr>
                  <th scope="col">{c.colCriteria}</th>
                  <th scope="col" className="kiosk-col-san">
                    {c.colSan}
                    <span className="kiosk-badge-inline">{c.colSanTag}</span>
                  </th>
                  <th scope="col">{c.colGreen}</th>
                  <th scope="col">{c.colWaha}</th>
                  <th scope="col">{c.colEvolution}</th>
                  <th scope="col">{c.colMeta}</th>
                </tr>
              </thead>
              <tbody>
                {c.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td className="kiosk-col-san">
                      <span className={toneClass(row.sanTone)}>{row.san}</span>
                    </td>
                    <td>
                      <span className={toneClass(row.greenTone)}>{row.green}</span>
                    </td>
                    <td>
                      <span className={toneClass(row.wahaTone)}>{row.waha}</span>
                    </td>
                    <td>
                      <span className={toneClass(row.evolutionTone)}>{row.evolution}</span>
                    </td>
                    <td>
                      <span className={toneClass(row.metaTone)}>{row.meta}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
