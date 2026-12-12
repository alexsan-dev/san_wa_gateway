import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { I18nProvider } from '../i18n/i18n-context';
import './globals.css';

export const metadata: Metadata = {
  title: 'SAN WhatsApp Gateway',
  description: 'Self-hosted anti-ban multi-app WhatsApp gateway.',
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-on-surface antialiased">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
