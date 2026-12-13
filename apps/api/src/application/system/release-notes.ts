import type { ReleaseNoteEntryDto } from '@san/contracts';

export const GATEWAY_VERSION = '0.2.2';

export const RELEASE_NOTES: ReleaseNoteEntryDto[] = [
  {
    version: '0.2.2',
    date: '2026-12-13',
    highlights: [
      'Actionable diagnostics: fatal errors now print an [ERR_CODE], a fix, and a link to docs/TROUBLESHOOTING.md.',
      'SAN Series branding refresh, French README mirror, and automatic GitHub Releases when publishing to npm.',
    ],
  },
  {
    version: '0.2.1',
    date: '2026-12-12',
    highlights: [
      'Keyless npm Trusted Publishing (OIDC) with automatic provenance attestation on Node 24 in GitHub Actions (.github/workflows/publish-npm.yml).',
      'Normalized package.json bin path for clean npm 11 publishing without manifest warnings.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-11',
    highlights: [
      'Production-first server installer (./install.sh) and unified san-wa CLI with bundled or external PostgreSQL/Redis profiles.',
      'Administrator password rotation, RFC 6238 TOTP two-factor authentication, 8 single-use recovery codes, and active session revocation (/settings).',
      'English default across API, Dashboard, CLI, and documentation with an instant EN/FR language switcher in the Dashboard UI.',
      'Integrated Setup Helper checklist and What\'s New release modal.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-07',
    highlights: [
      'Initial Control Plane release with WAHA (GOWS) sidecar, Anti-Ban pacing, ephemeral /pair#t= QR links, multi-app quotas, and FSM flows.',
    ],
  },
];
