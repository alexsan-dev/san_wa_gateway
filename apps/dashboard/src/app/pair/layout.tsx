import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Secure WhatsApp Pairing - SAN Gateway',
  description: 'Isolated ephemeral window for scanning the WhatsApp QR code.',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

export default function PairIsolatedLayout({ children }: { readonly children: ReactNode }) {
  return <div className="min-h-screen bg-background text-on-surface">{children}</div>;
}
