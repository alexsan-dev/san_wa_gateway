import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

function readWahaWebhookSecret(): string {
  const envRaw = fs.readFileSync(path.resolve(process.cwd(), '.env'), 'utf8');
  const match = envRaw.match(/^WAHA_WEBHOOK_SECRET=(.+)$/m);
  if (!match?.[1]) {
    throw new Error('WAHA_WEBHOOK_SECRET missing from .env');
  }
  return match[1].trim().replace(/^["']|["']$/g, '');
}

async function installWebVitalsObserver(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store = { lcp: 0, cls: 0, shiftSources: [] as string[] };
    (window as unknown as { __sanVitals?: typeof store }).__sanVitals = store;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          store.lcp = Math.max(store.lcp, entry.startTime);
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      // Ignore if unsupported
    }
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<
          PerformanceEntry & {
            hadRecentInput?: boolean;
            value?: number;
            sources?: Array<{ node?: Element | null }>;
          }
        >) {
          if (!entry.hadRecentInput && entry.value) {
            store.cls += entry.value;
            const tags = (entry.sources ?? []).map((s) =>
              s.node ? `${s.node.tagName.toLowerCase()}.${String(s.node.className).slice(0, 40)}` : 'null'
            );
            store.shiftSources.push(`${entry.value.toFixed(4)}:[${tags.join(',')}]`);
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      // Ignore if unsupported
    }
  });
}

async function collectDomAudit(page: Page) {
  return page.evaluate(() => {
    const rootWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    const interactive = Array.from(document.querySelectorAll('a, button, input, select, textarea'));
    const smallTargets: Array<{ tag: string; text: string; width: number; height: number }> = [];
    for (const el of interactive) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.width < 44 || rect.height < 44) {
        smallTargets.push({
          tag: el.tagName.toLowerCase(),
          text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    }
    const vitals = (
      window as unknown as { __sanVitals?: { lcp: number; cls: number; shiftSources: string[] } }
    ).__sanVitals ?? {
      lcp: 0,
      cls: 0,
      shiftSources: [],
    };
    return {
      scrollWidth: rootWidth,
      innerWidth,
      horizontalOverflow: rootWidth > innerWidth,
      touchTargetsLt44Count: smallTargets.length,
      smallTargets,
      lcpMs: Number(vitals.lcp.toFixed(2)),
      cls: Number(vitals.cls.toFixed(4)),
      shiftSources: vitals.shiftSources,
    };
  });
}

test.describe('SAN WhatsApp Gateway — Full E2E Flow & Live Multi-Viewport DOM Audit', () => {
  test('runs end-to-end login, isolated #t= QR pairing, app/quota/flow CRUD, outbound+pack FSM+HMAC, and live DOM/PNG capture', async ({
    browser,
    page,
    request,
  }) => {
    const outDir = path.resolve(process.cwd(), 'design/live-audit');
    fs.mkdirSync(outDir, { recursive: true });

    await installWebVitalsObserver(page);

    // 1. Admin Login -> Overview + SSE live badge
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.locator('#email').fill('admin@san-gateway.local');
    await page.locator('#password').fill('ChangeMe123!Strong');
    await page.getByRole('button', { name: 'Se connecter' }).click();

    await expect(page.getByRole('heading', { name: 'Supervision Temps Réel' })).toBeVisible();
    await expect(page.getByText('SSE En direct')).toBeVisible();

    const overviewVitals = await collectDomAudit(page);
    expect(overviewVitals.lcpMs).toBeLessThan(2500);
    expect(overviewVitals.cls).toBeLessThan(0.05);

    // 2. Create Session & generate ephemeral QR link
    await page.getByRole('link', { name: 'Sessions WA' }).click();
    await expect(page.getByRole('heading', { name: 'Sessions WhatsApp & Appairage QR' })).toBeVisible();
    await page.getByLabel('Nom de session').fill('Boutique E2E');
    await page.getByRole('button', { name: '+ Nouvelle Session' }).click();

    const sessionRow = page.getByRole('row', { name: /Boutique E2E/ });
    await expect(sessionRow).toBeVisible();
    await sessionRow.getByRole('button', { name: 'Lien QR' }).click();

    const pairInput = page.getByLabel('URL de pairing signée');
    await expect(pairInput).toBeVisible();
    const pairUrl = await pairInput.inputValue();
    expect(pairUrl).toContain('/pair#t=');

    // Fetch created session metadata via authenticated browser context
    const sessionsPayload = await page.evaluate(async () => {
      const r = await fetch('http://localhost:3333/api/v1/sessions', { credentials: 'include' });
      return (await r.json()) as { data: Array<{ id: string; label: string; providerSessionName: string }> };
    });
    const createdSession = sessionsPayload.data.find((s) => s.label === 'Boutique E2E');
    expect(createdSession).toBeTruthy();

    // 3. Open /pair#t= in isolated incognito Context 1 -> verify headers, hash scrub, no admin nav, QR PNG
    const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p1 = await ctx1.newPage();
    const navRes = await p1.goto(pairUrl);
    expect(navRes?.headers()['referrer-policy']).toBe('no-referrer');
    expect(navRes?.headers()['cache-control']).toContain('no-store');
    await p1.waitForFunction(() => window.location.hash === '');
    await expect(p1.getByRole('navigation', { name: 'Navigation principale' })).toHaveCount(0);

    const qrImg = p1.locator('img[alt="QR Code WhatsApp"]');
    await expect(qrImg).toBeVisible();
    const qrSrc = await qrImg.getAttribute('src');
    expect(qrSrc).toMatch(/^data:image\/png;base64,/);
    await p1.getByRole('button', { name: 'Actualiser l’état' }).click();
    await expect(qrImg).toBeVisible();
    await p1.screenshot({ path: path.join(outDir, 'pair-desktop.png'), fullPage: true });
    const pairDesktopAudit = await collectDomAudit(p1);
    expect(pairDesktopAudit.horizontalOverflow).toBe(false);
    expect(pairDesktopAudit.touchTargetsLt44Count).toBe(0);

    // 4. Open second tab (Context 2) -> verify Redis single-viewer lock 409 alert
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p2 = await ctx2.newPage();
    await p2.goto(pairUrl);
    await expect(
      p2.getByRole('alert').filter({ hasText: 'Lien déjà ouvert dans un autre navigateur' })
    ).toBeVisible();
    await p2.screenshot({ path: path.join(outDir, 'pair-locked-mobile.png'), fullPage: true });
    await ctx2.close();

    // 5. Promote WAHA session to WORKING -> Context 1 SSE receives 'open' + phone number
    const setRes = await request.post('http://127.0.0.1:3012/__e2e/set-session', {
      data: {
        name: createdSession!.providerSessionName,
        status: 'WORKING',
        phoneE164: '+33612345678',
      },
    });
    expect(setRes.ok()).toBe(true);

    await expect(p1.getByText('WhatsApp connecté avec succès')).toBeVisible({ timeout: 10_000 });
    await expect(p1.getByText('+33612345678')).toBeVisible();
    await p1.screenshot({ path: path.join(outDir, 'pair-open-desktop.png'), fullPage: true });
    await ctx1.close();

    // 6. Third context replay -> token consumed (expired/consumed)
    const ctx3 = await browser.newContext();
    const p3 = await ctx3.newPage();
    await p3.goto(pairUrl);
    await expect(
      p3.getByRole('alert').filter({ hasText: 'Lien QR expiré ou déjà consommé' })
    ).toBeVisible();
    await ctx3.close();

    // 7. Apps, one-time API key & Quota Matrix
    await page.getByRole('link', { name: 'Apps & Quotas' }).click();
    await expect(page.getByRole('heading', { name: 'Applications, Clés API & Quotas' })).toBeVisible();

    await page.getByLabel('Nom application').fill('App E2E');
    await page.getByLabel('Webhook URL').fill('http://127.0.0.1:3012/hook');
    await page.getByLabel('Secret HMAC Webhook').fill('e2e_client_webhook_secret_32chars');
    await page.getByRole('button', { name: '+ Créer App' }).click();
    await expect(page.getByText('App E2E').first()).toBeVisible();

    await page.getByRole('button', { name: '+ Générer Clé' }).click();
    const revealedBanner = page.getByText('Nouvelle clé API générée');
    await expect(revealedBanner).toBeVisible();
    const plainKey = ((await page.locator('code').first().textContent()) ?? '').trim();
    expect(plainKey.length).toBeGreaterThanOrEqual(24);

    await page.getByLabel('Limite journalière').fill('50');
    await page.getByLabel('Limite mensuelle').fill('1000');
    await page.getByLabel('Limite par minute').fill('30');
    await page.getByRole('button', { name: 'Appliquer Quota' }).click();
    await expect(page.getByText('0 / 50')).toBeVisible();

    // 8. Flows & Triggers ("pack" preset)
    await page.getByRole('link', { name: 'Triggers & Flows' }).click();
    await expect(page.getByRole('heading', { name: 'Triggers & Flows FSM Hybrides' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Créer le Flow (v1)' })).toBeEnabled();
    await page.getByRole('button', { name: 'Créer le Flow (v1)' }).click();
    await expect(page.getByText('Version active : v1')).toBeVisible();

    // 9. Send real API message (202) + trigger signed inbound "pack" + verify worker & HMAC client webhook
    const sendRes = await request.post('http://localhost:3333/api/v1/messages', {
      headers: {
        Authorization: `Bearer ${plainKey}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      data: {
        sessionId: createdSession!.id,
        to: '+33677778888',
        payload: { type: 'text', text: 'E2E Outbound Test' },
      },
    });
    expect(sendRes.status()).toBe(202);

    const wahaSecret = readWahaWebhookSecret();
    const inboundRaw = JSON.stringify({
      event: 'message',
      session: createdSession!.providerSessionName,
      payload: {
        id: 'e2e_in_pack_1',
        from: '33699998888@c.us',
        body: 'pack',
      },
    });
    const wahaSig = crypto.createHmac('sha256', wahaSecret).update(inboundRaw, 'utf8').digest('hex');

    const inRes = await request.post('http://localhost:3333/internal/webhooks/waha', {
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-hmac': wahaSig,
      },
      data: inboundRaw,
    });
    expect(inRes.status()).toBe(200);

    await expect
      .poll(async () => {
        const res = await request.get('http://127.0.0.1:3012/__e2e/sent');
        const json = (await res.json()) as { items: Array<{ body: Record<string, unknown> }> };
        const texts = json.items.map((m) => String(m.body.text ?? ''));
        return texts.some((t) => t.includes('E2E Outbound Test')) && texts.some((t) => t.includes('1. *Pack Starter*'));
      }, { timeout: 12_000 })
      .toBe(true);

    await expect
      .poll(async () => {
        const res = await request.get('http://127.0.0.1:3012/__e2e/webhooks');
        const json = (await res.json()) as {
          items: Array<{ headers: Record<string, string | undefined>; body: string }>;
        };
        return json.items.length >= 1;
      }, { timeout: 12_000 })
      .toBe(true);

    const hooksJson = (await (await request.get('http://127.0.0.1:3012/__e2e/webhooks')).json()) as {
      items: Array<{ headers: Record<string, string | undefined>; body: string }>;
    };
    const firstHook = hooksJson.items[0]!;
    const expectedHmac = crypto
      .createHmac('sha256', 'e2e_client_webhook_secret_32chars')
      .update(firstHook.body, 'utf8')
      .digest('hex');
    expect(firstHook.headers['x-wa-signature-256']).toBe(expectedHmac);

    // 10. Verify Logs & Overview KPIs reflect activity
    await page.getByRole('link', { name: 'Logs & DLQ' }).click();
    await expect(page.getByText('33677778888@c.us').first()).toBeVisible();
    await expect(page.getByText('33699998888@c.us').first()).toBeVisible();

    await page.getByRole('link', { name: 'Supervision' }).click();
    await expect(page.getByText('Messages sortants 24h')).toBeVisible();
    await expect(page.getByText('Boutique E2E').first()).toBeVisible();

    // 11. Live multi-viewport DOM audit & PNG captures on authenticated routes
    const routes = [
      { slug: 'overview', route: '/' },
      { slug: 'sessions', route: '/sessions' },
      { slug: 'apps', route: '/apps' },
      { slug: 'flows', route: '/flows' },
      { slug: 'logs', route: '/logs' },
    ];
    const viewports = [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'tablet', width: 820, height: 1180 },
      { name: 'mobile', width: 390, height: 844 },
    ];

    const auditReport: Array<{
      route: string;
      viewport: string;
      horizontalOverflow: boolean;
      touchTargetsLt44Count: number;
      lcpMs: number;
      cls: number;
      smallTargets: Array<{ tag: string; text: string; width: number; height: number }>;
    }> = [];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const r of routes) {
        await page.goto(r.route, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('.animate-pulse')).toHaveCount(0);
        await expect(page.locator('h1')).toBeVisible();
        await page.evaluate(() => new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
        const metrics = await collectDomAudit(page);
        await page.screenshot({ path: path.join(outDir, `${r.slug}-${vp.name}.png`), fullPage: true });
        auditReport.push({
          route: r.route,
          viewport: `${vp.name} (${vp.width}x${vp.height})`,
          horizontalOverflow: metrics.horizontalOverflow,
          touchTargetsLt44Count: metrics.touchTargetsLt44Count,
          lcpMs: metrics.lcpMs,
          cls: metrics.cls,
          smallTargets: metrics.smallTargets,
        });
        expect(metrics.horizontalOverflow, `${r.route} @ ${vp.name} overflow`).toBe(false);
        expect(metrics.touchTargetsLt44Count, `${r.route} @ ${vp.name} small targets`).toBe(0);
        if (r.route === '/') {
          expect(metrics.lcpMs, `LCP on / @ ${vp.name}`).toBeLessThan(2500);
          expect(metrics.cls, `CLS on / @ ${vp.name} sources=${metrics.shiftSources.join('; ')}`).toBeLessThan(0.05);
        }
      }
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.animate-pulse')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Supervision Temps Réel' })).toBeVisible();
    await page.getByRole('button', { name: /Passer en mode clair/ }).click();
    await page.evaluate(() => new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
    await page.screenshot({ path: path.join(outDir, 'overview-light-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: /Passer en mode sombre/ }).click();

    fs.writeFileSync(
      path.resolve(process.cwd(), 'design/audit-live-authenticated.json'),
      `${JSON.stringify({ overviewVitals, pairDesktopAudit, auditReport }, null, 2)}\n`,
      'utf8'
    );
  });
});
