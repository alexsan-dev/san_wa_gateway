import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Appairage WhatsApp Sécurisé — SAN Gateway',
  description: 'Fenêtre éphémère isolée pour scan du QR code WhatsApp.',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export default function PairIsolatedLayout({ children }: { readonly children: ReactNode }) {
  return <div className="min-h-screen bg-background text-on-surface">{children}</div>;
}
