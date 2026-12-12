import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function decodeBase32(input: string): Buffer {
  const clean = input.replace(/=+$/g, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) throw new Error(`Invalid Base32 character: ${char}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateTotp(secretBase32: string, timestampMs: number): string {
  const step = Math.floor(timestampMs / 30_000);
  const counter = Buffer.alloc(8);
  counter.writeUInt32BE(Math.floor(step / 0x1_0000_0000), 0);
  counter.writeUInt32BE(step >>> 0, 4);
  const hmac = crypto.createHmac('sha1', decodeBase32(secretBase32)).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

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

test.describe('SAN WhatsApp Gateway - Full E2E Flow & Live Multi-Viewport DOM Audit', () => {
  test('runs EN/FR i18n, What\'s New, Setup Helper, password & TOTP 2FA security, QR pairing, apps/flows, outbound+HMAC, and DOM audit', async ({
    browser,
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const outDir = path.resolve(process.cwd(), 'design/live-audit');
    fs.mkdirSync(outDir, { recursive: true });

    await installWebVitalsObserver(page);

    // 1. Login + EN <-> FR Switcher -> Overview, Setup Checklist & What's New
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Administrator Console' })).toBeVisible();
    await page.getByRole('button', { name: 'Switch language to French' }).click();
    await expect(page.getByRole('heading', { name: 'Console Administrateur' })).toBeVisible();
    await page.getByRole('button', { name: /Passer l[\u2019']interface en anglais/ }).click();
    await expect(page.getByRole('heading', { name: 'Administrator Console' })).toBeVisible();

    await page.locator('#email').fill('admin@san-gateway.local');
    await page.locator('#password').fill('ChangeMe123!Strong');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { name: 'Real-Time Supervision' })).toBeVisible();
    await expect(page.getByText('SSE Live')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Production Setup Checklist' })).toBeVisible();

    await page.getByRole('button', { name: /What's New/ }).click();
    await expect(page.getByRole('heading', { name: "What's New in SAN WhatsApp Gateway" })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    const overviewVitals = await collectDomAudit(page);
    expect(overviewVitals.lcpMs).toBeLessThan(2500);
    expect(overviewVitals.cls).toBeLessThan(0.05);

    // 2. Security (/settings): password rotation, RFC 6238 TOTP enroll, logout, 2FA login, recovery disable, sessions list
    await page.getByRole('link', { name: 'Security', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Administrator Security' })).toBeVisible();
    await expect(page.getByText('Current', { exact: true })).toBeVisible();

    await page.locator('#pw-current').fill('ChangeMe123!Strong');
    await page.locator('#pw-new').fill('RotatedPass123!Strong');
    await page.locator('#pw-confirm').fill('RotatedPass123!Strong');
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByText(/Password updated cleanly\./)).toBeVisible();

    await page.locator('#pw-current').fill('RotatedPass123!Strong');
    await page.locator('#pw-new').fill('ChangeMe123!Strong');
    await page.locator('#pw-confirm').fill('ChangeMe123!Strong');
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByText(/Password updated cleanly\./)).toBeVisible();

    await page.getByRole('button', { name: 'Enable 2FA TOTP' }).click();
    await expect(page.locator('img[alt="Two-factor TOTP QR code"]')).toBeVisible();

    const codeTexts = await page.locator('code').allTextContents();
    const secretBase32 = codeTexts.map((v) => v.trim()).find((v) => /^[A-Z2-7]{20,}$/.test(v));
    const recoveryCode = codeTexts.map((v) => v.trim()).find((v) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(v));
    expect(secretBase32).toBeTruthy();
    expect(recoveryCode).toBeTruthy();

    await page.locator('#totp-enable-code').fill(generateTotp(secretBase32!, Date.now()));
    await page.getByRole('button', { name: 'Verify & enable 2FA' }).click();
    await expect(page.getByText('Two-factor TOTP is protecting your administrator account.')).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Administrator Console' })).toBeVisible();

    await page.locator('#email').fill('admin@san-gateway.local');
    await page.locator('#password').fill('ChangeMe123!Strong');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Two-Factor Verification' })).toBeVisible();

    // Use next step (+30s within RFC 6238 +/-1 window) to avoid colliding with the consumed setup step
    await page.locator('#totpCode').fill(generateTotp(secretBase32!, Date.now() + 30_000));
    await page.getByRole('button', { name: 'Verify & sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Real-Time Supervision' })).toBeVisible();

    await page.getByRole('link', { name: 'Security', exact: true }).click();
    await page.locator('#totp-disable-pw').fill('ChangeMe123!Strong');
    await page.locator('#totp-disable-code').fill(recoveryCode!);
    await page.getByRole('button', { name: 'Disable 2FA' }).click();
    await expect(page.getByText('Two-factor authentication has been disabled.')).toBeVisible();

    // 3. Create Session & generate ephemeral QR link
    await page.getByRole('link', { name: 'WhatsApp Sessions', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'WhatsApp Sessions & QR Pairing' })).toBeVisible();
    await page.getByLabel('Session label').fill('Boutique E2E');
    await page.getByRole('button', { name: '+ New Session' }).click();

    const sessionRow = page.getByRole('row', { name: /Boutique E2E/ });
    await expect(sessionRow).toBeVisible();
    await sessionRow.getByRole('button', { name: 'QR Link' }).click();

    const pairInput = page.getByLabel('Signed pairing URL');
    await expect(pairInput).toBeVisible();
    const pairUrl = await pairInput.inputValue();
    expect(pairUrl).toContain('/pair#t=');

    const sessionsPayload = await page.evaluate(async () => {
      const r = await fetch('http://localhost:3333/api/v1/sessions', { credentials: 'include' });
      return (await r.json()) as { data: Array<{ id: string; label: string; providerSessionName: string }> };
    });
    const createdSession = sessionsPayload.data.find((s) => s.label === 'Boutique E2E');
    expect(createdSession).toBeTruthy();

    // 4. Open /pair#t= in isolated incognito Context 1 -> headers, hash scrub, no admin nav, QR PNG
    const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p1 = await ctx1.newPage();
    const navRes = await p1.goto(pairUrl);
    expect(navRes?.headers()['referrer-policy']).toBe('no-referrer');
    expect(navRes?.headers()['cache-control']).toContain('no-store');
    await p1.waitForFunction(() => window.location.hash === '');
    await expect(p1.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0);

    const qrImg = p1.locator('img[alt="WhatsApp QR Code"]');
    await expect(qrImg).toBeVisible();
    const qrSrc = await qrImg.getAttribute('src');
    expect(qrSrc).toMatch(/^data:image\/png;base64,/);
    await p1.getByRole('button', { name: 'Refresh status' }).click();
    await expect(qrImg).toBeVisible();
    await p1.screenshot({ path: path.join(outDir, 'pair-desktop.png'), fullPage: true });
    const pairDesktopAudit = await collectDomAudit(p1);
    expect(pairDesktopAudit.horizontalOverflow).toBe(false);
    expect(pairDesktopAudit.touchTargetsLt44Count).toBe(0);

    // 5. Open second tab (Context 2) -> verify Redis single-viewer lock 409 alert
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p2 = await ctx2.newPage();
    await p2.goto(pairUrl);
    await expect(
      p2.getByRole('alert').filter({ hasText: 'Link already open in another browser' })
    ).toBeVisible();
    await p2.screenshot({ path: path.join(outDir, 'pair-locked-mobile.png'), fullPage: true });
    await ctx2.close();

    // 6. Promote WAHA session to WORKING -> Context 1 SSE receives 'open' + phone number
    const setRes = await request.post('http://127.0.0.1:3012/__e2e/set-session', {
      data: {
        name: createdSession!.providerSessionName,
        status: 'WORKING',
        phoneE164: '+33612345678',
      },
    });
    expect(setRes.ok()).toBe(true);

    await expect(p1.getByText('WhatsApp connected successfully')).toBeVisible({ timeout: 10_000 });
    await expect(p1.getByText('+33612345678')).toBeVisible();
    await p1.screenshot({ path: path.join(outDir, 'pair-open-desktop.png'), fullPage: true });
    await ctx1.close();

    // 7. Third context replay -> token consumed
    const ctx3 = await browser.newContext();
    const p3 = await ctx3.newPage();
    await p3.goto(pairUrl);
    await expect(
      p3.getByRole('alert').filter({ hasText: 'QR link expired or already consumed' })
    ).toBeVisible();
    await ctx3.close();

    // 8. Apps, one-time API key & Quota Matrix
    await page.getByRole('link', { name: 'Apps & Quotas', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Applications, API Keys & Quotas' })).toBeVisible();

    await page.getByLabel('Application name').fill('App E2E');
    await page.getByLabel('Webhook URL').fill('http://127.0.0.1:3012/hook');
    await page.getByLabel('Webhook HMAC Secret').fill('e2e_client_webhook_secret_32chars');
    await page.getByRole('button', { name: '+ Create App' }).click();
    await expect(page.getByText('App E2E').first()).toBeVisible();

    await page.getByRole('button', { name: '+ Generate Key' }).click();
    await expect(page.getByText('New API key generated (shown once — copy it now)')).toBeVisible();
    const plainKey = ((await page.locator('code').first().textContent()) ?? '').trim();
    expect(plainKey.length).toBeGreaterThanOrEqual(24);

    await page.getByLabel('Daily limit').fill('50');
    await page.getByLabel('Monthly limit').fill('1000');
    await page.getByLabel('Per-minute limit').fill('30');
    await page.getByRole('button', { name: 'Apply Quota' }).click();
    await expect(page.getByText('0 / 50')).toBeVisible();

    // 9. Flows & Triggers ("pack" preset)
    await page.getByRole('link', { name: 'Triggers & Flows', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Hybrid FSM Triggers & Flows' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create Flow (v1)' })).toBeEnabled();
    await page.getByRole('button', { name: 'Create Flow (v1)' }).click();
    await expect(page.getByText('Active version: v1')).toBeVisible();

    // 10. Send real API message (202) + trigger signed inbound "pack" + verify worker & HMAC client webhook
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

    // 11. Verify Logs & Overview KPIs + 5/5 Setup Checklist completion
    await page.getByRole('link', { name: 'Logs & DLQ', exact: true }).click();
    await expect(page.getByText('33677778888@c.us').first()).toBeVisible();
    await expect(page.getByText('33699998888@c.us').first()).toBeVisible();

    await page.getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(page.getByText('Outbound messages (24h)')).toBeVisible();
    await expect(page.getByText('Boutique E2E').first()).toBeVisible();

    // 12. Live multi-viewport DOM audit & PNG captures on all authenticated routes including /settings
    const routes = [
      { slug: 'overview', route: '/' },
      { slug: 'sessions', route: '/sessions' },
      { slug: 'apps', route: '/apps' },
      { slug: 'flows', route: '/flows' },
      { slug: 'logs', route: '/logs' },
      { slug: 'settings', route: '/settings' },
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
    await expect(page.getByRole('heading', { name: 'Real-Time Supervision' })).toBeVisible();
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await page.evaluate(() => new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
    await page.screenshot({ path: path.join(outDir, 'overview-light-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();

    fs.writeFileSync(
      path.resolve(process.cwd(), 'design/audit-live-authenticated.json'),
      `${JSON.stringify({ overviewVitals, pairDesktopAudit, auditReport }, null, 2)}\n`,
      'utf8'
    );
  });
});
