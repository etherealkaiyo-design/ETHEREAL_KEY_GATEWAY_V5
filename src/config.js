export const VERSION = '5.0.0';

export function getPublicBaseUrl(req, env) {
  if (env.PUBLIC_BASE_URL) return String(env.PUBLIC_BASE_URL).replace(/\/+$/, '');
  return new URL(req.url).origin;
}

export function getAdminTelegramIds(env) {
  return String(env.TELEGRAM_ADMIN_IDS || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

export function isCookieSecure(env) {
  return String(env?.COOKIE_SECURE ?? 'true').toLowerCase() !== 'false';
}
