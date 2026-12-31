import { LandingPage } from '../components/landing/landing-page';
import { OverviewClient } from '../components/overview/overview-client';
import { isLandingPageEnabled } from '../lib/landing-config';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  if (isLandingPageEnabled()) {
    return <LandingPage />;
  }
  return <OverviewClient />;
}
