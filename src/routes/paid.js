import { getAllSettings, getSetting, rateLimit } from '../db.js';
import { resolveVisitor } from '../middleware/visitor.js';
import { getPaymentProvider } from '../payments/index.js';
import { jsonResponse, redirectResponse, verifySameOrigin } from '../security.js';
import {
  completeVerifiedPayment,
  createManualUpiPayment,
  createRazorpayOrder,
  getPlanById,
  listActivePaidPlans,
  recoverRazorpayOrder,
} from '../services/payment-service.js';
import { notifyAdminsTelegram } from '../services/notification-service.js';
import { readForm, readJson } from '../validation.js';
import { renderPaidPage } from '../views/paid.js';

export function registerPaidRoutes(router) {
  router.get('/paid', async (req, env) => {
    const visitor = await resolveVisitor(req, env);
    const url = new URL(req.url);
    const [settings, plans, latestPayment] = await Promise.all([
      getAllSettings(env),
      listActivePaidPlans(env),
      env.DB.prepare('SELECT * FROM payments WHERE visitor_id=? ORDER BY id DESC LIMIT 1')
        .bind(visitor.visitorId)
        .first(),
    ]);

    return visitor.attachCookie(
      renderPaidPage({
        env,
        settings,
        plans,
        selectedPlanId: url.searchParams.get('plan'),
        latestPayment,
        queryStatus: url.searchParams.get('payment') || '',
        errorMsg: url.searchParams.get('err') || '',
      })
    );
  });

  router.post('/paid/request', async (req, env) => {
    if (!verifySameOrigin(req)) return new Response('Cross-origin POST rejected', { status: 403 });
    if ((await getSetting(env, 'paid_enabled', '1')) !== '1') {
      return new Response('Paid keys disabled', { status: 403 });
    }
    const mode = await getSetting(env, 'payment_mode', 'both');
    if (!['manual', 'both'].includes(mode)) {
      return new Response('Manual payments disabled', { status: 403 });
    }
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateLimit(env, `payreq:${ip}`, 5, 600))) {
      return new Response('Too many payment submissions. Try later.', { status: 429 });
    }

    const visitor = await resolveVisitor(req, env);
    const f = await readForm(req);
    const ref = String(f.reference || '').trim();
    if (ref.length < 4 || ref.length > 120) {
      return visitor.attachCookie(redirectResponse('/paid?err=Valid+payment+reference+is+required'));
    }

    const plan = await getPlanById(env, f.plan_id);
    if (!plan || plan.kind !== 'paid' || !plan.active) {
      return visitor.attachCookie(redirectResponse('/paid?err=Selected+plan+is+unavailable'));
    }

    const res = await createManualUpiPayment(env, { visitorId: visitor.visitorId, plan, reference: ref });
    if (!res.ok) {
      const q = res.code === 'already_pending' ? 'already_pending' : 'duplicate';
      return visitor.attachCookie(redirectResponse(`/paid?plan=${plan.id}&payment=${q}`));
    }

    await notifyAdminsTelegram(env, {
      dedupePrefix: `admin_new_pay:${res.paymentId}`,
      text: `💳 NEW MANUAL PAYMENT #${res.paymentId}\nPlan: ${plan.name}\nAmount: ₹${(plan.price_paise / 100).toFixed(2)}\nUTR/Ref: ${ref}`,
      replyMarkup: {
        inline_keyboard: [
          [
            { text: '✅ Approve', callback_data: `approve_pay:${res.paymentId}` },
            { text: '❌ Reject', callback_data: `reject_pay:${res.paymentId}` },
          ],
        ],
      },
    });

    return visitor.attachCookie(redirectResponse(`/paid?plan=${plan.id}&payment=pending`));
  });

  router.post('/paid/create-order', async (req, env) => {
    if (!verifySameOrigin(req)) return jsonResponse({ error: 'Cross-origin POST rejected' }, 403);
    if ((await getSetting(env, 'paid_enabled', '1')) !== '1') {
      return jsonResponse({ error: 'Paid keys disabled' }, 403);
    }
    const mode = await getSetting(env, 'payment_mode', 'both');
    if (!['automatic', 'both'].includes(mode)) {
      return jsonResponse({ error: 'Automatic payments disabled' }, 403);
    }
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateLimit(env, `order:${ip}`, 10, 300))) {
      return jsonResponse({ error: 'Too many order requests. Try later.' }, 429);
    }

    const visitor = await resolveVisitor(req, env);
    let body;
    try {
      body = await readJson(req);
    } catch {
      return jsonResponse({ error: 'Invalid JSON' }, 400);
    }

    const plan = await getPlanById(env, body?.plan_id);
    if (!plan || plan.kind !== 'paid' || !plan.active || plan.price_paise < 100) {
      return jsonResponse({ error: 'Selected plan is unavailable' }, 400);
    }

    const created = await createRazorpayOrder(env, { visitorId: visitor.visitorId, plan });
    if (!created.ok) return jsonResponse({ error: created.error }, created.status || 502);

    return visitor.attachCookie(
      jsonResponse({
        order_id: created.orderId,
        amount: created.amountPaise,
        currency: created.currency,
        key_id: created.keyId,
        name: await getSetting(env, 'app_name', env.APP_NAME || 'Ethereal Key Gateway'),
      })
    );
  });

  router.post('/paid/checkout/success', async (req, env) => {
    const f = await readForm(req);
    const orderId = String(f.order_id || '');
    const paymentId = String(f.payment_id || '');
    const signature = String(f.signature || '');

    const provider = getPaymentProvider('razorpay');
    const valid = await provider.verifyCheckout({ env, orderId, paymentId, signature });
    if (!valid) {
      return jsonResponse({ error: 'Payment signature verification failed' }, 400);
    }

    const p = await env.DB.prepare('SELECT * FROM payments WHERE provider_order_id=? OR reference=?')
      .bind(orderId, orderId)
      .first();
    if (!p) return jsonResponse({ error: 'Order not found' }, 404);

    const done = await completeVerifiedPayment(env, {
      paymentId: p.id,
      providerPaymentId: paymentId,
      eventType: 'razorpay.checkout_verified',
      providerEventId: `checkout:${paymentId}`,
      note: 'Razorpay signature verified',
    });
    if (!done.ok) return jsonResponse({ error: done.reason || 'Payment completion failed' }, 400);

    return jsonResponse({ url: `/key/${done.keyCode}` });
  });

  router.post('/paid/verify-order', async (req, env) => {
    if (!verifySameOrigin(req)) return new Response('Cross-origin POST rejected', { status: 403 });
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateLimit(env, `recpay:${ip}`, 10, 300))) {
      return new Response('Too many verification attempts. Try later.', { status: 429 });
    }
    const visitor = await resolveVisitor(req, env);
    const f = await readForm(req);
    const orderId = String(f.order_id || '').trim();
    if (!orderId) return visitor.attachCookie(redirectResponse('/paid?payment=not_captured'));

    const res = await recoverRazorpayOrder(env, { visitorId: visitor.visitorId, orderId });
    if (!res.ok) {
      return visitor.attachCookie(redirectResponse('/paid?payment=not_captured'));
    }
    return visitor.attachCookie(redirectResponse(`/key/${res.keyCode}`));
  });
}
