import type { DashboardDictionary } from '../en/index';
import { appsFr } from './apps';
import { authFr } from './auth';
import { commonFr } from './common';
import { flowsFr } from './flows';
import { landingFr } from './landing';
import { landingSectionsFr } from './landing-sections';
import { logsFr } from './logs';
import { overviewFr } from './overview';
import { pairFr } from './pair';
import { sessionsFr } from './sessions';
import { settingsFr } from './settings';

export const fr = {
  common: commonFr,
  auth: authFr,
  overview: overviewFr,
  sessions: sessionsFr,
  apps: appsFr,
  flows: flowsFr,
  landing: landingFr,
  landingSections: landingSectionsFr,
  logs: logsFr,
  settings: settingsFr,
  pair: pairFr,
} satisfies DashboardDictionary;

export default fr;
