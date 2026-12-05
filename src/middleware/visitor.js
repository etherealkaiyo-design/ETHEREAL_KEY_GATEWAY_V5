import { ensureVisitor } from '../db.js';
import { getCookie, now, setCookie, sha256hex, signed, verifySigned } from '../security.js';
import { isValidUuid } from '../validation.js';

export async function resolveVisitor(req, env) {
  const raw = getCookie(req, 'ekg_v5_visitor');
  let visitorId = null;
  let needSetCookie = false;

  if (raw && raw.length <= 220) {
    if (env.SESSION_SECRET && String(env.SESSION_SECRET).length >= 16) {
      if (raw.includes('.') && (await verifySigned(raw, env.SESSION_SECRET))) {
        const candidate = raw.slice(0, raw.lastIndexOf('.'));
        if (isValidUuid(candidate)) visitorId = candidate;
      }
    } else if (isValidUuid(raw)) {
      visitorId = raw;
    }
  }

  const url = new URL(req.url);
  const linkToken = url.searchParams.get('link');
  if (linkToken && linkToken.length <= 160) {
    const tokenHash = await sha256hex(linkToken);
    const link = await env.DB.prepare(
      'SELECT * FROM telegram_link_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>?'
    )
      .bind(tokenHash, now())
      .first();
    if (link) {
      const upd = await env.DB.prepare(
        'UPDATE telegram_link_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL'
      )
        .bind(now(), tokenHash)
        .run();
      if (upd.meta?.changes) {
        visitorId = link.visitor_id;
        needSetCookie = true;
      }
    }
  }

  if (!visitorId) {
    visitorId = crypto.randomUUID();
    needSetCookie = true;
  }

  await ensureVisitor(env, visitorId);

  let cookieHeader = null;
  if (needSetCookie) {
    const val =
      env.SESSION_SECRET && String(env.SESSION_SECRET).length >= 16
        ? await signed(visitorId, env.SESSION_SECRET)
        : visitorId;
    cookieHeader = setCookie('ekg_v5_visitor', val, env);
  }

  return {
    visitorId,
    attachCookie(res) {
      if (!cookieHeader) return res;
      const h = new Headers(res.headers);
      h.append('Set-Cookie', cookieHeader);
      return new Response(res.body, { status: res.status, headers: h });
    },
  };
}
