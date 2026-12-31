export function isLandingPageEnabled(): boolean {
  const raw = (process.env.ENABLE_LANDING_PAGE ?? '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes';
}
