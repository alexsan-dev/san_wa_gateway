export const landingSectionsEn = {
  narrative: {
    heading: '02 / Why teams switch',
    intro:
      'Replace per-instance SaaS bills and fragile single-script bots with one sovereign gateway built for real operations.',
    chapters: [
      {
        tag: 'THE TRAP',
        title: 'SaaS lock-in vs fragile scripts',
        body: 'Per-instance SaaS gateways multiply monthly bills for every app sharing a line. Raw WhatsApp Web scripts push concurrent bursts straight into session bans and expose admin QR screens to clients.',
      },
      {
        tag: 'MULTIPLEX',
        title: 'One number, strict app isolation',
        body: 'Issue dedicated san_live_* keys per app with independent daily, monthly, and per-minute quotas. Redis Lua enforces 24h idempotency while BullMQ serializes outbound delivery per session with 1.2s-3.5s human jitter.',
      },
      {
        tag: 'OPERATORS',
        title: 'Sovereign Day-2 operations',
        body: 'Pair client phones via isolated single-viewer /pair#t= links, secure admins with RFC 6238 TOTP 2FA and 8 recovery codes, and rely on san-wa for daily pg_dump backups, updates, diagnostics, and <30s rollback.',
      },
    ],
  },
  drivers: {
    heading: '03 / Driver reversibility contract',
    intro:
      'WhatsAppProviderPort keeps your applications decoupled from the underlying transport. Roadmap drivers fail closed with HTTP 501 DRIVER_NOT_IMPLEMENTED until complete.',
    activeLabel: 'ACTIVE TODAY',
    activeName: 'waha_gows',
    activeDesc: 'Production-ready WhatsApp Web GOWS sidecar behind internal Docker networks with HMAC webhook verification.',
    roadmapLabel: 'FAIL-CLOSED ROADMAP',
    roadmapItems: [
      { name: 'baileys', status: 'HTTP 501 placeholder' },
      { name: 'meta_cloud', status: 'HTTP 501 placeholder' },
    ],
  },
  install: {
    heading: '04 / Install on your Linux server',
    intro:
      'Run directly on Ubuntu 22.04/24.04 or Debian 12 as root/sudo. No GitHub Actions required. Landing page stays off by default — pass --with-landing to enable /.',
    tabNpx: 'npx (One-Liner)',
    tabClone: 'git clone + install.sh',
    copySnippet: 'Copy snippet',
    copiedSnippet: 'Copied',
    npxSnippet: `# Run on your VPS (Ubuntu 22.04/24.04 or Debian 12)
sudo npx @alexsan-dev/san-wa-gateway

# Optional: enable this public landing page on /
# (admin console moves cleanly to /dashboard)
sudo npx @alexsan-dev/san-wa-gateway --with-landing`,
    cloneSnippet: `# Zero Node.js required on the server
git clone https://github.com/alexsan-dev/san_wa_gateway.git /opt/san-wa-src
cd /opt/san-wa-src
sudo ./install.sh

# Optional: enable landing page on / (default: false -> /login)
sudo ./install.sh --with-landing`,
    opsHeading: 'Day-2 CLI (san-wa)',
    opsSnippet: `sudo san-wa status          # Release & container health
sudo san-wa doctor          # Permissions, DB & Redis audit
sudo san-wa check-update    # Check GitHub Releases
sudo san-wa update          # Backup -> pull -> migrate -> health
sudo san-wa rollback        # Revert release (< 30 seconds)
sudo san-wa backup          # Compressed pg_dump + SHA-256
sudo san-wa reset-password --disable-2fa`,
  },
  footer: {
    tagline: 'Open-source MIT self-hosted multi-app WhatsApp gateway.',
    links: {
      github: 'GitHub',
      docs: 'Install Docs',
      openapi: 'OpenAPI 3.1',
      troubleshooting: 'Troubleshooting',
      console: 'Console Sign In',
    },
    disclaimer:
      'Independent open-source software, not affiliated with or endorsed by WhatsApp LLC or Meta Platforms, Inc. Operating unofficial WhatsApp Web drivers (waha_gows) is at your own risk and must comply with WhatsApp Terms of Service, opt-in consent, and applicable privacy laws. Official meta_cloud integration is currently a fail-closed roadmap placeholder.',
  },
} as const;
