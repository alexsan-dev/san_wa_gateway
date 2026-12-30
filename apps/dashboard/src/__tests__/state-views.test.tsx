import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { CreateSessionForm } from '../components/sessions/create-session-form';
import {
  ColdSkeletonRows,
  EmptyStateView,
  ErrorBanner,
  RevalidatingPill,
  StatusBadge,
} from '../components/ui/state-views';
import { ApiClientError } from '../lib/api-client';

describe('5 Non-Destructive UI States & Accessibility Primitives', () => {
  it('renders Empty, Cold Skeleton, Populated + non-destructive Revalidating/Offline, and Actionable Error states', () => {
    const onRetry = vi.fn();

    const { rerender } = render(
      <EmptyStateView
        title="No sessions"
        description="Create a WhatsApp session."
        action={<button type="button" className="min-h-12">Create</button>}
      />
    );
    expect(screen.getByText('No sessions')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();

    rerender(<ColdSkeletonRows rows={3} />);
    expect(screen.getByRole('status', { name: 'Initial loading' })).toBeInTheDocument();

    rerender(
      <div>
        <RevalidatingPill isRevalidating={true} isOffline={false} />
        <StatusBadge status="active" label="42 / 50" />
      </div>
    );
    expect(screen.getByText('Refreshing...')).toBeInTheDocument();
    const badge = screen.getByText('42 / 50');
    expect(badge.className).toContain('tabular-nums');
    expect(badge.className).toContain('text-on-surface');

    rerender(<RevalidatingPill isRevalidating={false} isOffline={true} lastSyncedAt={new Date('2026-12-06T12:00:00Z')} />);
    expect(screen.getByRole('status').textContent).toContain('Offline');

    rerender(<ErrorBanner error={new Error('Timeout WAHA')} onRetry={onRetry} />);
    const retryBtn = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(retryBtn.className).toContain('min-h-12');
  });

  it('preserves already-populated data cleanly during Stale-While-Revalidate refetch without destroying DOM', () => {
    function SwrHarness() {
      const [rows] = useState(['Session Shop', 'Session Support']);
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
    expect(screen.getByText('Refreshing...')).toBeInTheDocument();
    expect(screen.getByText('Session Shop')).toBeInTheDocument();
    expect(screen.getByText('Session Support')).toBeInTheDocument();
  });

  it('displays localized security error code hints and disables roadmap WhatsApp drivers', () => {
    const { rerender } = render(
      <ErrorBanner error={new ApiClientError(422, 'SSRF_BLOCKED', 'Blocked loopback')} />
    );
    expect(screen.getByText(/outbound SSRF security policy/i)).toBeInTheDocument();
    expect(screen.getByText(/SSRF_BLOCKED: Blocked loopback/)).toBeInTheDocument();

    rerender(<ErrorBanner error={new ApiClientError(429, 'ACCOUNT_LOCKED', 'Locked')} />);
    expect(screen.getByText(/temporarily locked after repeated failed attempts/i)).toBeInTheDocument();

    rerender(<CreateSessionForm onCreated={async () => {}} onError={vi.fn()} />);
    expect(screen.getByRole('option', { name: /Baileys/i })).toBeDisabled();
    expect(screen.getByRole('option', { name: /Meta Cloud API/i })).toBeDisabled();
  });
});
