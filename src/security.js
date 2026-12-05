import { isCookieSecure } from './config.js';

export const htmlEsc = (s = '') =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const now = () => new Date().toISOString();

export const b64u = (b) =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

export const unb64u = (s) => {
  let v = String(s).replace(/-/g, '+').replace(/_/g, '/');
  v += '='.repeat((4 - (v.length % 4)) % 4);
  return Uint8Array.from(atob(v), (c) => c.charCodeAt(0));
};

export async function sha256Bytes(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value))));
}

export async function sha256hex(value) {
  const b = await sha256Bytes(value);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function mac(secret, msg) {
  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return b64u(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
}

export async function macHex(secret, msg) {
  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function constantTime(a, b) {
  const [da, db] = await Promise.all([sha256Bytes(String(a ?? '')), sha256Bytes(String(b ?? ''))]);
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i];
  return diff === 0;
}

// PBKDF2-SHA256 password hashing (100,000 iterations, 16-byte random salt)
export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2$100000$${b64u(salt)}$${b64u(bits)}`;
}

export async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 10000) return false;
  const salt = unb64u(parts[2]);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256
  );
  return await constantTime(b64u(bits), parts[3]);
}

export async function signed(value, secret) {
  return `${value}.${await mac(secret, value)}`;
}

export async function verifySigned(token, secret) {
  if (!token || !secret) return false;
  const i = token.lastIndexOf('.');
  if (i < 1) return false;
  return await constantTime(await mac(secret, token.slice(0, i)), token.slice(i + 1));
}

export function getCookie(req, name) {
  return (req.headers.get('Cookie') || '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

export function setCookie(name, val, env, age = 31536000, sameSite = 'Lax') {
  const secure = isCookieSecure(env);
  return `${name}=${val}; Path=/; Max-Age=${age}; HttpOnly;${secure ? ' Secure;' : ''} SameSite=${sameSite}`;
}

export function verifySameOrigin(req) {
  const expectedOrigin = new URL(req.url).origin;
  const origin = req.headers.get('Origin');
  if (origin) {
    try {
      return new URL(origin).origin === expectedOrigin;
    } catch {
      return false;
    }
  }
  const referer = req.headers.get('Referer');
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }
  return true;
}

export function securityHeaders(extra = {}, { isHtml = false, isAdmin = false } = {}) {
  const base = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };
  if (isHtml) {
    base['Content-Security-Policy'] = isAdmin
      ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'self'; frame-ancestors 'none'"
      : "default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com; base-uri 'self'; frame-ancestors 'none'";
  }
  return { ...base, ...extra };
}

export function jsonResponse(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: securityHeaders({ 'content-type': 'application/json; charset=utf-8', ...headers }),
  });
}

export function redirectResponse(url, headers = {}) {
  return new Response(null, {
    status: 303,
    headers: securityHeaders({ Location: url, ...headers }),
  });
}
