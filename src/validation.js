const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(v) {
  return UUID_RE.test(String(v || ''));
}

export function isValidHttpUrl(s) {
  try {
    const u = new URL(String(s || ''));
    return ['https:', 'http:'].includes(u.protocol);
  } catch {
    return false;
  }
}

export function sanitizeRedirectTarget(rawTarget, allowedHosts = []) {
  if (!isValidHttpUrl(rawTarget)) return null;
  if (!allowedHosts.length) return rawTarget;
  try {
    const u = new URL(rawTarget);
    if (allowedHosts.includes(u.hostname.toLowerCase())) return rawTarget;
    return null;
  } catch {
    return null;
  }
}

export function clampInt(val, min, max, fallback = min) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export async function readForm(req, maxBytes = 65536) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new Error('Payload too large');
  const fd = await req.formData();
  return Object.fromEntries(fd);
}

export async function readJson(req, maxBytes = 65536) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new Error('Payload too large');
  const text = await req.text();
  if (text.length > maxBytes) throw new Error('Payload too large');
  return JSON.parse(text);
}
