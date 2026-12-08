import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  ColdSkeletonRows,
  EmptyStateView,
  ErrorBanner,
  RevalidatingPill,
  StatusBadge,
} from '../components/ui/state-views';

describe('5 Non-Destructive UI States & Accessibility Primitives', () => {
  it('renders Empty, Cold Skeleton, Populated + non-destructive Revalidating/Offline, and Actionable Error states', () => {
    const onRetry = vi.fn();

    const { rerender } = render(
      <EmptyStateView
        title="Aucune session"
        description="Créez une session."
        action={<button type="button" className="min-h-12">Créer</button>}
      />
    );
    expect(screen.getByText('Aucune session')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Créer' })).toBeInTheDocument();

    rerender(<ColdSkeletonRows rows={3} />);
    expect(screen.getByRole('status', { name: 'Chargement initial' })).toBeInTheDocument();

    rerender(
      <div>
        <RevalidatingPill isRevalidating={true} isOffline={false} />
        <StatusBadge status="active" label="42 / 50" />
      </div>
    );
    expect(screen.getByText('Actualisation…')).toBeInTheDocument();
    const badge = screen.getByText('42 / 50');
    expect(badge.className).toContain('tabular-nums');
    expect(badge.className).toContain('text-on-surface');

    rerender(<RevalidatingPill isRevalidating={false} isOffline={true} lastSyncedAt={new Date('2026-12-06T12:00:00Z')} />);
    expect(screen.getByRole('status').textContent).toContain('Hors ligne');

    rerender(<ErrorBanner error={new Error('Timeout WAHA')} onRetry={onRetry} />);
    const retryBtn = screen.getByRole('button', { name: 'Réessayer' });
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(retryBtn.className).toContain('min-h-12');
  });

  it('preserves already-populated data cleanly during Stale-While-Revalidate refetch without destroying DOM', () => {
    function SwrHarness() {
      const [rows] = useState(['Session Boutique', 'Session Support']);
      const [revalidating, setRevalidating] = useState(false);
      return (
        <div>
          <RevalidatingPill isRevalidating={revalidating} />
          <button type="button" onClick={() => setRevalidating(true)}>
            Refetch
          </button>
          <ul>
            {rows.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      );
    }

    render(<SwrHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Refetch' }));
    expect(screen.getByText('Actualisation…')).toBeInTheDocument();
    expect(screen.getByText('Session Boutique')).toBeInTheDocument();
    expect(screen.getByText('Session Support')).toBeInTheDocument();
  });
});
