import {
  b64u,
  constantTime,
  getCookie,
  hashPassword,
  now,
  setCookie,
  sha256hex,
  signed,
  verifyPassword,
  verifySigned,
} from '../security.js';

export async function ensureBootstrapAdmin(env) {
  const existing = await env.DB.prepare('SELECT id FROM admins LIMIT 1').first();
  if (existing) return;
  const user = String(env.ADMIN_USER || 'admin').trim();
  const pass = String(env.ADMIN_PASSWORD || '');
  if (!pass) return;
  const hash = await hashPassword(pass);
  const ts = now();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO admins(username,password_hash,role,active,created_at,updated_at) VALUES(?,?,'owner',1,?,?)"
  )
    .bind(user, hash, ts, ts)
    .run();
}

export async function authenticateAdmin(env, username, password) {
  await ensureBootstrapAdmin(env);
  const admin = await env.DB.prepare('SELECT * FROM admins WHERE username=? AND active=1')
    .bind(String(username || '').trim())
    .first();
  if (!admin) return null;
  const ok = await verifyPassword(String(password || ''), admin.password_hash);
  return ok ? admin : null;
}

export async function createAdminSession(req, env, adminId) {
  const rawBytes = new Uint8Array(24);
  crypto.getRandomValues(rawBytes);
  const rawToken = b64u(rawBytes);
  const tokenHash = await sha256hex(rawToken);
  const csrfBytes = new Uint8Array(24);
  crypto.getRandomValues(csrfBytes);
  const csrfToken = b64u(csrfBytes);

  const id = crypto.randomUUID();
  const ts = now();
  const exp = new Date(Date.now() + 86400000).toISOString();
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const ua = String(req.headers.get('User-Agent') || '').slice(0, 160);

  await env.DB.prepare(
    'INSERT INTO admin_sessions(id,admin_id,token_hash,csrf_token,ip,user_agent,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)'
  )
    .bind(id, adminId, tokenHash, csrfToken, ip, ua, exp, ts)
    .run();

  const cookieVal = await signed(rawToken, env.SESSION_SECRET);
  return {
    cookieHeader: setCookie('ekg_v5_admin', cookieVal, env, 86400, 'Strict'),
    csrfToken,
    sessionId: id,
  };
}

export async function getAdminSession(req, env) {
  if (!env.SESSION_SECRET || String(env.SESSION_SECRET).length < 32) return null;
  const cookie = getCookie(req, 'ekg_v5_admin');
  if (!cookie || !(await verifySigned(cookie, env.SESSION_SECRET))) return null;
  const rawToken = cookie.slice(0, cookie.lastIndexOf('.'));
  const tokenHash = await sha256hex(rawToken);
  const sess = await env.DB.prepare(
    'SELECT s.*, a.username, a.role FROM admin_sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND a.active=1'
  )
    .bind(tokenHash, now())
    .first();
  return sess || null;
}

export async function verifyAdminCsrf(req, sess, formObj) {
  const provided = String(formObj?._csrf || req.headers.get('X-CSRF-Token') || '');
  if (!sess?.csrf_token || !provided) return false;
  return await constantTime(sess.csrf_token, provided);
}

export async function revokeAdminSession(env, sessionId) {
  await env.DB.prepare('UPDATE admin_sessions SET revoked_at=? WHERE id=?').bind(now(), sessionId).run();
}

export async function revokeAllAdminSessions(env, adminId) {
  await env.DB.prepare('UPDATE admin_sessions SET revoked_at=? WHERE admin_id=? AND revoked_at IS NULL')
    .bind(now(), adminId)
    .run();
}
