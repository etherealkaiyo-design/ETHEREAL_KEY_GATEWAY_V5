import { getPublicBaseUrl } from '../config.js';
import { getAllSettings, getSetting, rateLimit } from '../db.js';
import { resolveVisitor } from '../middleware/visitor.js';
import { now, redirectResponse, verifySameOrigin } from '../security.js';
import { issueFreeKeyAtomic } from '../services/key-service.js';
import { sendTelegramNotification } from '../services/notification-service.js';
import { getVisitorStageProgress, startStageSession, verifyStageByConfirmOrApi } from '../services/verification-service.js';
import { renderFreePage } from '../views/free.js';

export function registerFreeRoutes(router) {
  router.get('/free', async (req, env) => {
    const visitor = await resolveVisitor(req, env);
    const url = new URL(req.url);
    const [settings, progress, existingKey] = await Promise.all([
      getAllSettings(env),
      getVisitorStageProgress(env, visitor.visitorId),
      env.DB.prepare(
        "SELECT * FROM keys WHERE visitor_id=? AND kind='free' AND status='active' AND (expires_at IS NULL OR expires_at>?) ORDER BY id DESC LIMIT 1"
      )
        .bind(visitor.visitorId, now())
        .first(),
    ]);

    return visitor.attachCookie(
      renderFreePage({
        env,
        settings,
        progress,
        freeEnabled: (settings.free_enabled ?? '1') === '1',
        existingKey,
        errorMsg: url.searchParams.get('err') || '',
        infoMsg: url.searchParams.get('info') || '',
      })
    );
  });

  router.post(/^\/free\/stage\/(\d+)\/start$/, async (req, env, ctx, [stageId]) => {
    if (!verifySameOrigin(req)) return new Response('Cross-origin POST rejected', { status: 403 });
    if ((await getSetting(env, 'free_enabled', '1')) !== '1') {
      return new Response('FREE keys disabled', { status: 403 });
    }
    const visitor = await resolveVisitor(req, env);
    const res = await startStageSession(env, {
      visitorId: visitor.visitorId,
      stageId: Number(stageId),
      baseUrl: getPublicBaseUrl(req, env),
    });
    if (!res.ok) {
      return visitor.attachCookie(redirectResponse(`/free?err=${encodeURIComponent(res.reason)}`));
    }
    return visitor.attachCookie(redirectResponse(res.redirectUrl));
  });

  router.post(/^\/free\/stage\/(\d+)\/verify$/, async (req, env, ctx, [stageId]) => {
    if (!verifySameOrigin(req)) return new Response('Cross-origin POST rejected', { status: 403 });
    if ((await getSetting(env, 'free_enabled', '1')) !== '1') {
      return new Response('FREE keys disabled', { status: 403 });
    }
    const visitor = await resolveVisitor(req, env);
    const res = await verifyStageByConfirmOrApi(env, {
      visitorId: visitor.visitorId,
      stageId: Number(stageId),
    });
    if (!res.ok) {
      return visitor.attachCookie(redirectResponse(`/free?err=${encodeURIComponent(res.reason)}`));
    }
    return visitor.attachCookie(redirectResponse('/free?info=Stage+verified+successfully'));
  });

  router.post('/free/claim', async (req, env) => {
    if (!verifySameOrigin(req)) return new Response('Cross-origin POST rejected', { status: 403 });
    if ((await getSetting(env, 'free_enabled', '1')) !== '1') {
      return new Response('FREE keys disabled', { status: 403 });
    }
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateLimit(env, `free_claim:${ip}`, 20, 300))) {
      return new Response('Too many free key requests. Try later.', { status: 429 });
    }

    const visitor = await resolveVisitor(req, env);
    const progress = await getVisitorStageProgress(env, visitor.visitorId);
    if (!progress.allVerified) {
      return visitor.attachCookie(redirectResponse('/free?err=Complete+all+verification+stages+in+order+first'));
    }

    const freePlan = await env.DB.prepare("SELECT id, duration_minutes FROM plans WHERE kind='free' AND active=1 ORDER BY sort_order,id LIMIT 1").first();
    const durationMinutes = Number(await getSetting(env, 'free_expiry_minutes', String(freePlan?.duration_minutes ?? 1440)));
    const cooldownMinutes = Number(await getSetting(env, 'free_cooldown_minutes', '0'));
    const maxActive = Number(await getSetting(env, 'free_max_active', '1'));

    const outcome = await issueFreeKeyAtomic(env, {
      visitorId: visitor.visitorId,
      planId: freePlan?.id || null,
      durationMinutes,
      cooldownMinutes,
      maxActive,
    });

    if (outcome.status === 'cooldown') {
      return visitor.attachCookie(
        redirectResponse(`/free?err=${encodeURIComponent(`Please wait ${outcome.retryAfterMinutes} minute(s) before claiming another free key.`)}`)
      );
    }

    if (outcome.status === 'issued') {
      await sendTelegramNotification(env, {
        visitorId: visitor.visitorId,
        dedupeKey: `free_key:${outcome.key.id}`,
        text: `✅ Your FREE key is ready!\n\n🔑 ${outcome.key.code}\nValidity: ${outcome.key.expires_at || 'Lifetime'}\n\nKeep this key private.`,
      });
    }

    return visitor.attachCookie(redirectResponse(`/key/${outcome.key.code}`));
  });
}
