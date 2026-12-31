import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { I18nProvider } from '../i18n/i18n-context';
import { isLandingPageEnabled } from '../lib/landing-config';
import { RuntimeConfigProvider } from '../lib/runtime-config-context';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'SAN WhatsApp Gateway',
  description: 'Self-hosted anti-ban multi-app WhatsApp gateway.',
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  const landingEnabled = isLandingPageEnabled();
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-on-surface antialiased">
        <RuntimeConfigProvider landingEnabled={landingEnabled}>
          <I18nProvider>{children}</I18nProvider>
        </RuntimeConfigProvider>
      </body>
    </html>
  );
}
