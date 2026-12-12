'use client';

import { AdminUserDtoSchema, type AdminUserDto } from '@san/contracts';
import { useI18n } from '../../i18n/i18n-context';
import { apiGetSuccess } from '../../lib/api-client';
import { useSwrQuery } from '../../lib/use-swr-query';
import { DashboardShell } from '../layout/dashboard-shell';
import { ColdSkeletonRows, ErrorBanner } from '../ui/state-views';
import { PasswordChangeCard } from './password-change-card';
import { SessionsListCard } from './sessions-list-card';
import { TotpSetupCard } from './totp-setup-card';

export function SettingsClient() {
  const { t } = useI18n();
  const meQuery = useSwrQuery<AdminUserDto>('settings:me', (signal) =>
    apiGetSuccess('/api/v1/auth/me', AdminUserDtoSchema, signal)
  );

  return (
    <DashboardShell
      title={t.settings.title}
      subtitle={t.settings.subtitle}
      isRevalidating={meQuery.isRevalidating}
      isOffline={meQuery.isOffline}
      lastSyncedAt={meQuery.lastSyncedAt}
    >
      <ErrorBanner error={meQuery.error} onRetry={() => void meQuery.refetch()} />

      {meQuery.isColdLoading ? (
        <ColdSkeletonRows rows={4} />
      ) : meQuery.data ? (
        <div className="min-w-0 space-y-6">
          <div className="grid min-w-0 gap-6 lg:grid-cols-2">
            <PasswordChangeCard onChanged={() => meQuery.refetch()} />
            <TotpSetupCard
              totpEnabled={meQuery.data.totpEnabled}
              onUpdated={() => meQuery.refetch()}
            />
          </div>
          <SessionsListCard />
        </div>
      ) : null}
    </DashboardShell>
  );
}
