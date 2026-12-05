import { getAllSettings, rateLimit } from '../db.js';
import { getAdminSession } from '../middleware/auth.js';
import { resolveVisitor } from '../middleware/visitor.js';
import { jsonResponse } from '../security.js';
import { verifyKeyApi } from '../services/key-service.js';
import { readJson } from '../validation.js';
import { renderKeyPage } from '../views/key.js';

export function registerKeyRoutes(router) {
  router.get(/^\/key\/((?:EKF|EKP|EK)-[A-Z0-9-]+)$/, async (req, env, ctx, [code]) => {
    const visitor = await resolveVisitor(req, env);
    const adminSess = await getAdminSession(req, env);
    const k = await env.DB.prepare('SELECT * FROM keys WHERE code=?').bind(code).first();

    if (!k || k.status !== 'active' || (k.expires_at && Date.parse(k.expires_at) <= Date.now())) {
      return new Response('Key unavailable or expired', { status: 404 });
    }

    // Visitor ownership check: never expose another visitor's key
    if (!adminSess && k.visitor_id !== visitor.visitorId) {
      return new Response('You do not have permission to view this key', { status: 403 });
    }

    const settings = await getAllSettings(env);
    return visitor.attachCookie(renderKeyPage({ env, settings, key: k }));
  });

  router.post('/api/v1/keys/verify', async (req, env) => {
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateLimit(env, `verify:${ip}`, 60, 60))) {
      return jsonResponse({ valid: false, reason: 'rate_limited' }, 429);
    }
    let payload;
    try {
      payload = await readJson(req);
    } catch {
      return jsonResponse({ error: 'Invalid JSON' }, 400);
    }
    const result = await verifyKeyApi(env, payload?.key, payload?.device_id);
    return jsonResponse(result.body, result.status);
  });
}
