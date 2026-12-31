import type { DashboardDictionary } from '../en/index';

export const landingSectionsFr: DashboardDictionary['landingSections'] = {
  narrative: {
    heading: '02 / Pourquoi auto-héberger',
    intro:
      'Remplacez les abonnements par instance et les scripts fragiles par une passerelle souveraine taillée pour la production.',
    chapters: [
      {
        tag: 'LE PIÈGE',
        title: 'Verrouillage SaaS ou scripts fragiles',
        body: 'Les passerelles facturées par instance font exploser la facture pour chaque application branchée. À l’inverse, les scripts bruts déclenchent des blocages sous rafale et exposent le QR admin.',
      },
      {
        tag: 'MULTIPLEX',
        title: 'Un numéro, isolation stricte',
        body: 'Attribuez des clés san_live_* dédiées avec quotas quotidiens, mensuels et par minute. Redis Lua assure l’idempotence 24h et BullMQ sérialise chaque session avec un jitter humain de 1,2s à 3,5s.',
      },
      {
        tag: 'OPÉRATIONS',
        title: 'Maintenance Jour-2 souveraine',
        body: 'Appairez vos clients via un lien /pair#t= isolé mono-lecteur, protégez l’admin par 2FA TOTP RFC 6238 (8 codes de secours) et pilotez sauvegardes pg_dump, mises à jour et rollback <30s avec san-wa.',
      },
    ],
  },
  drivers: {
    heading: '03 / Contrat de réversibilité',
    intro:
      'WhatsAppProviderPort découple vos applications du moteur de transport. Les drivers en feuille de route retournent HTTP 501 DRIVER_NOT_IMPLEMENTED (fail-closed).',
    activeLabel: 'ACTIF EN PRODUCTION',
    activeName: 'waha_gows',
    activeDesc: 'Sidecar WhatsApp Web GOWS isolé sur réseau Docker interne avec vérification HMAC des webhooks.',
    roadmapLabel: 'FEUILLE DE ROUTE (FAIL-CLOSED)',
    roadmapItems: [
      { name: 'baileys', status: 'Placeholder HTTP 501' },
      { name: 'meta_cloud', status: 'Placeholder HTTP 501' },
    ],
  },
  install: {
    heading: '04 / Installer sur votre serveur Linux',
    intro:
      'À exécuter sur Ubuntu 22.04/24.04 ou Debian 12 en root/sudo. Aucune CI/CD requise. Cette landing page reste désactivée par défaut — passez --with-landing pour l’activer sur /.',
    tabNpx: 'npx (1 commande)',
    tabClone: 'git clone + install.sh',
    copySnippet: 'Copier le script',
    copiedSnippet: 'Copié',
    npxSnippet: `# Sur votre VPS (Ubuntu 22.04/24.04 ou Debian 12)
sudo npx @alexsan-dev/san-wa-gateway

# Optionnel : activer cette landing page publique sur /
# (la console admin passe proprement sur /dashboard)
sudo npx @alexsan-dev/san-wa-gateway --with-landing`,
    cloneSnippet: `# Aucun Node.js requis sur le serveur
git clone https://github.com/alexsan-dev/san_wa_gateway.git /opt/san-wa-src
cd /opt/san-wa-src
sudo ./install.sh

# Optionnel : activer la landing page sur / (défaut : false -> /login)
sudo ./install.sh --with-landing`,
    opsHeading: 'CLI Jour-2 (san-wa)',
    opsSnippet: `sudo san-wa status          # Release et santé des conteneurs
sudo san-wa doctor          # Audit permissions, DB et Redis
sudo san-wa check-update    # Vérifier GitHub Releases
sudo san-wa update          # Backup -> pull -> migrate -> health
sudo san-wa rollback        # Revenir en arrière (< 30 secondes)
sudo san-wa backup          # pg_dump compressé + SHA-256
sudo san-wa reset-password --disable-2fa`,
  },
  footer: {
    tagline: 'Passerelle WhatsApp multi-apps open-source MIT auto-hébergée.',
    links: {
      github: 'GitHub',
      docs: 'Guide d’installation',
      openapi: 'OpenAPI 3.1',
      troubleshooting: 'Dépannage',
      console: 'Connexion console',
    },
    disclaimer:
      'Logiciel open-source indépendant, non affilié ni approuvé par WhatsApp LLC ou Meta Platforms, Inc. L’usage des drivers WhatsApp Web non officiels (waha_gows) se fait à vos risques et doit respecter les conditions WhatsApp, le consentement opt-in et la législation sur la vie privée. Le connecteur officiel meta_cloud est actuellement en feuille de route (HTTP 501).',
  },
};
