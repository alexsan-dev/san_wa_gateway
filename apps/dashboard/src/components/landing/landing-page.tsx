'use client';

import { useState } from 'react';
import { LandingComparison } from './landing-comparison';
import { LandingFooter } from './landing-footer';
import { LandingHero } from './landing-hero';
import { LandingInstall } from './landing-install';
import { LandingNarrative } from './landing-narrative';
import { LandingNav } from './landing-nav';

export function LandingPage() {
  const [activeIdx, setActiveIdx] = useState(0);

  return (
    <div className="san-landing">
      <LandingNav />
      <main>
        <LandingHero activeIdx={activeIdx} onSelectApp={setActiveIdx} />
        <LandingComparison />
        <LandingNarrative activeIdx={activeIdx} />
        <LandingInstall />
      </main>
      <LandingFooter />
    </div>
  );
}
