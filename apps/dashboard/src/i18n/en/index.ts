import { appsEn } from './apps';
import { authEn } from './auth';
import { commonEn } from './common';
import { flowsEn } from './flows';
import { logsEn } from './logs';
import { overviewEn } from './overview';
import { pairEn } from './pair';
import { sessionsEn } from './sessions';
import { settingsEn } from './settings';

export const en = {
  common: commonEn,
  auth: authEn,
  overview: overviewEn,
  sessions: sessionsEn,
  apps: appsEn,
  flows: flowsEn,
  logs: logsEn,
  settings: settingsEn,
  pair: pairEn,
} as const;

export type DeepWiden<T> = T extends string
  ? string
  : T extends Record<string, unknown>
    ? { readonly [K in keyof T]: DeepWiden<T[K]> }
    : T;

export type DashboardDictionary = DeepWiden<typeof en>;

export default en;
