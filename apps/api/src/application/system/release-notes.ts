import type { ReleaseNoteEntryDto } from '@san/contracts';

export const GATEWAY_VERSION = '0.4.1';

export const RELEASE_NOTES: ReleaseNoteEntryDto[] = [
  {
    version: '0.4.1',
    date: '2026-12-31',
    highlights: [
      'Fixed local container build permissions (restored umask after san-wa backup, normalized staged release permissions in san-wa update and install.sh, and enforced non-root readability in Dockerfile.api and Dockerfile.dashboard to prevent missing meta/_journal.json errors).',
      'Hardened san-wa update, cmd_up, and cmd_rollback to fail fast on migration, startup, or healthcheck failures and reliably restore IMAGE_TAG and roll back via a subshell guard.',
      'Serialized GHCR multi-arch builds and delayed npm publishing until matching GHCR api and dashboard image manifests are available.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-12-31',
    highlights: [
      'Added an optional public open-source landing page (State Kiosk Print aesthetic, bilingual EN/FR, self-hosted WOFF2 fonts, interactive multi-app ticket diagram, and honest market comparison matrix) disabled by default via ENABLE_LANDING_PAGE=false.',
      'Added runtime toggling (--with-landing / --no-landing in install.sh, provision-vps.sh, and bootstrap-vps.sh; /dashboard route for the authenticated console when enabled) and documented zero-reinstall hosted activation in docs/OPERATIONS.md.',
    ],
  },
  {
    version: '0.3.2',
    date: '2026-12-30',
    highlights: [
      'Guarded session.status webhooks against out-of-order downgrades using event timestamps and live provider checks, plus startup WAHA reconciliation (with a 15s delayed retry).',
      'Added upgrade-aware installer wizard (--upgrade, --no-update-check, existing install & GitHub Releases detection), self-updating host CLI on root san-wa update, san-wa check-update, and CLI version drift warning in san-wa doctor.',
    ],
  },
  {
    version: '0.3.1',
    date: '2026-12-30',
    highlights: [
      'Fixed GHCR multi-arch container workflow input (file:) and CI Docker Compose validation env file handling.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-30',
    highlights: [
      'Security hardening: DNS-pinned SSRF egress guard (422 SSRF_BLOCKED), CSRF protection (403 CSRF_REJECTED), Redis login lockout (429 ACCOUNT_LOCKED), Argon2id concurrency cap, session rotation on password change, fail-closed production secret checks, and hardened Docker Compose / proxy templates.',
      'Daily ops hardening: fixed san-wa doctor PostgreSQL/Redis checks, enforced root:root ownership boundaries on APP_DIR and sudoers, added logrotate rules, and shipped migration 0002 indexes and per-app idempotency constraints.',
      'WAHA GOWS inbound fix: nested poll.vote parsing, resilient stanza-ID lookup for pollMessageId across @lid/@c.us, _data.Info.SenderAlt phone JID resolution, and filtering of fromMe/reaction/broadcast/newsletter noise.',
    ],
  },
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
