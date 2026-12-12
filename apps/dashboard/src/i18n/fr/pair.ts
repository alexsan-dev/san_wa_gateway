import type { DashboardDictionary } from '../en/index';

export const pairFr: DashboardDictionary['pair'] = {
  eyebrow: 'Canal Isolé · Sans Navigation Admin',
  connectPrefix: 'Connecter',
  defaultTitle: 'Appairage WhatsApp Éphémère',
  step1: '1. Ouvrez WhatsApp sur le téléphone dédié.',
  step2: '2. Accédez à Appareils connectés → Connecter un appareil.',
  step3: '3. Scannez le QR code ci-contre avant expiration.',
  securityTitle: 'Sécurité active',
  securityDetails: 'Verrou mono-spectateur Redis · Cookie SameSite=Strict · Referrer-Policy: no-referrer',
  badgeOpen: '1/3→3/3 Connecté',
  badgeReady: '2/3 En attente scan',
  badgeVerifying: '1/3 Vérification',
  missingTokenError: 'Jeton d’appairage manquant ou invalide dans le fragment URL.',
  networkError: 'Erreur réseau',
  status: {
    openTitle: 'WhatsApp connecté avec succès',
    verifiedNumberFallback: 'Numéro actif vérifié',
    linkBurnedNote: 'Ce lien a été révoqué de façon définitive.',
    claimedLockTitle: 'Lien déjà ouvert dans un autre navigateur',
    timelockTitle: 'Session bloquée (Timelock 463)',
    expiredTitle: 'Lien QR expiré ou déjà consommé',
    errorTitle: 'Erreur de session QR',
    qrAlt: 'QR Code WhatsApp',
    generatingQr: 'Génération du QR GOWS…',
    refreshStatus: 'Actualiser l’état',
  },
};
