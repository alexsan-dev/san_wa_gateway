import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'SAN WhatsApp Gateway',
  description: 'Passerelle WhatsApp souveraine, anti-ban et multi-apps.',
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-screen bg-background text-on-surface antialiased">{children}</body>
    </html>
  );
}
