import type { SystemInfoDto, WaDriver } from '@san/contracts';
import { count, eq, isNull } from 'drizzle-orm';
import { schema, type DbClient } from '../../infrastructure/db/client.js';
import { GATEWAY_VERSION, RELEASE_NOTES } from './release-notes.js';

export class SystemInfoService {
  constructor(
    private readonly db: DbClient,
    private readonly waDriver: WaDriver
  ) {}

  async getSystemInfo(adminUserId: string): Promise<SystemInfoDto> {
    const [adminRows, activeSessionRows, appRows, keyRows] = await Promise.all([
      this.db
        .select({
          passwordChangedAt: schema.adminUsers.passwordChangedAt,
          totpEnabled: schema.adminUsers.totpEnabled,
        })
        .from(schema.adminUsers)
        .where(eq(schema.adminUsers.id, adminUserId))
        .limit(1),
      this.db
        .select({ total: count() })
        .from(schema.waSessions)
        .where(eq(schema.waSessions.status, 'active')),
      this.db.select({ total: count() }).from(schema.apps),
      this.db
        .select({ total: count() })
        .from(schema.apiKeys)
        .where(isNull(schema.apiKeys.revokedAt)),
    ]);

    const admin = adminRows[0];
    const passwordChanged = Boolean(admin?.passwordChangedAt);
    const totpEnabled = Boolean(admin?.totpEnabled);
    const hasActiveSession = Number(activeSessionRows[0]?.total ?? 0) > 0;
    const hasApp = Number(appRows[0]?.total ?? 0) > 0;
    const hasApiKey = Number(keyRows[0]?.total ?? 0) > 0;

    const completedSteps = [
      passwordChanged,
      totpEnabled,
      hasActiveSession,
      hasApp,
      hasApiKey,
    ].filter(Boolean).length;

    return {
      version: GATEWAY_VERSION,
      waDriver: this.waDriver,
      nodeVersion: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      setupChecklist: {
        passwordChanged,
        totpEnabled,
        hasActiveSession,
        hasApp,
        hasApiKey,
        completedSteps,
        totalSteps: 5,
      },
      releaseNotes: RELEASE_NOTES,
    };
  }
}
