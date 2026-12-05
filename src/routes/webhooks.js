import { getPaymentProvider } from '../payments/index.js';
import { jsonResponse } from '../security.js';
import { completeVerifiedPayment } from '../services/payment-service.js';
import { verifyStageByCallback } from '../services/verification-service.js';
import { readJson } from '../validation.js';

export function registerWebhookRoutes(router) {
  router.post('/api/v1/provider/verification-callback', async (req, env) => {
    let payload;
    try {
      payload = await readJson(req);
    } catch {
      return jsonResponse({ error: 'Invalid JSON' }, 400);
    }
    const res = await verifyStageByCallback(env, { req, payload });
    if (!res.ok) return jsonResponse({ error: res.reason }, res.status || 400);
    return jsonResponse({ ok: true, stage_id: res.stageId });
  });

  router.post('/api/v1/payments/razorpay-webhook', async (req, env) => {
    const sig = req.headers.get('X-Razorpay-Signature') || '';
    const rawBody = await req.text();
    if (rawBody.length > 131072) return jsonResponse({ error: 'Payload too large' }, 413);

    const provider = getPaymentProvider('razorpay');
    if (!(await provider.verifyWebhook({ env, rawBody, signature: sig }))) {
      return jsonResponse({ error: 'Invalid webhook signature' }, 401);
    }

    let ev;
    try {
      ev = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ error: 'Invalid JSON' }, 400);
    }

    if (ev.event === 'payment.captured') {
      const ent = ev.payload?.payment?.entity || {};
      const orderId = ent.order_id;
      const paymentId = ent.id || '';
      if (orderId) {
        const p = await env.DB.prepare('SELECT * FROM payments WHERE provider_order_id=? OR reference=?')
          .bind(orderId, orderId)
          .first();
        if (p) {
          await completeVerifiedPayment(env, {
            paymentId: p.id,
            providerPaymentId: paymentId,
            eventType: 'razorpay.webhook_captured',
            providerEventId: `webhook:${paymentId || orderId}`,
            note: 'Razorpay webhook verified',
          });
        }
      }
    }

    return jsonResponse({ received: true });
  });
}
