import { getPaymentProvider } from '../payments/index.js';
import { now } from '../security.js';
import { logAudit } from './audit-service.js';
import { issueKey } from './key-service.js';
import { sendTelegramNotification } from './notification-service.js';

export async function listActivePaidPlans(env) {
  return (
    (await env.DB.prepare("SELECT * FROM plans WHERE kind='paid' AND active=1 ORDER BY sort_order ASC, id ASC").all())
      .results || []
  );
}

export async function getPlanById(env, planId) {
  return await env.DB.prepare('SELECT * FROM plans WHERE id=?').bind(Number(planId)).first();
}

export async function createManualUpiPayment(env, { visitorId, plan, reference }) {
  const existingPending = await env.DB.prepare(
    "SELECT id FROM payments WHERE visitor_id=? AND provider='manual_upi' AND status='pending' LIMIT 1"
  )
    .bind(visitorId)
    .first();
  if (existingPending) {
    return { ok: false, code: 'already_pending' };
  }

  const orderRef = 'ORD-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
  const ts = now();
  try {
    const res = await env.DB.prepare(
      "INSERT INTO payments(order_ref,visitor_id,plan_id,provider,amount_paise,currency,reference,status,created_at,updated_at) VALUES(?,?,?,'manual_upi',?,?,?,'pending',?,?)"
    )
      .bind(orderRef, visitorId, plan.id, plan.price_paise, plan.currency || 'INR', reference, ts, ts)
      .run();
    const paymentId = res.meta?.last_row_id;
    await env.DB.prepare(
      'INSERT INTO payment_events(payment_id,event_type,payload_json,status,created_at) VALUES(?,?,?,?,?)'
    )
      .bind(paymentId, 'manual.submitted', JSON.stringify({ reference, planId: plan.id }), 'processed', ts)
      .run();
    return { ok: true, paymentId, orderRef };
  } catch {
    return { ok: false, code: 'duplicate_reference' };
  }
}

export async function createRazorpayOrder(env, { visitorId, plan }) {
  const provider = getPaymentProvider('razorpay');
  const orderRef = 'ORD-' + crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
  const created = await provider.createOrder({
    env,
    amountPaise: plan.price_paise,
    currency: plan.currency || 'INR',
    receipt: orderRef,
    notes: { visitor_id: visitorId, plan_id: String(plan.id), order_ref: orderRef },
  });
  if (!created.ok) return created;

  const ts = now();
  const res = await env.DB.prepare(
    "INSERT INTO payments(order_ref,visitor_id,plan_id,provider,provider_order_id,amount_paise,currency,reference,status,created_at,updated_at) VALUES(?,?,?,'razorpay',?,?,?,?,'pending',?,?)"
  )
    .bind(orderRef, visitorId, plan.id, created.orderId, plan.price_paise, plan.currency || 'INR', created.orderId, ts, ts)
    .run();

  const paymentId = res.meta?.last_row_id;
  await env.DB.prepare(
    'INSERT INTO payment_events(payment_id,event_type,payload_json,status,created_at) VALUES(?,?,?,?,?)'
  )
    .bind(paymentId, 'razorpay.order_created', JSON.stringify({ orderId: created.orderId }), 'processed', ts)
    .run();

  return {
    ok: true,
    paymentId,
    orderRef,
    orderId: created.orderId,
    keyId: created.keyId,
    amountPaise: plan.price_paise,
    currency: plan.currency || 'INR',
  };
}

export async function completeVerifiedPayment(
  env,
  { paymentId, providerPaymentId = '', eventType = 'payment.verified', providerEventId = null, note = '' }
) {
  if (providerEventId) {
    const dup = await env.DB.prepare('SELECT id FROM payment_events WHERE provider_event_id=?')
      .bind(providerEventId)
      .first();
    if (dup) {
      const p = await env.DB.prepare('SELECT * FROM payments WHERE id=?').bind(paymentId).first();
      return { ok: true, deduplicated: true, keyCode: p?.key_code || null };
    }
  }

  const p = await env.DB.prepare('SELECT * FROM payments WHERE id=?').bind(paymentId).first();
  if (!p) return { ok: false, reason: 'Payment not found' };
  if (p.status === 'paid' && p.key_code) {
    return { ok: true, alreadyPaid: true, keyCode: p.key_code };
  }
  if (p.status !== 'pending') {
    return { ok: false, reason: `Payment cannot be completed from status '${p.status}'` };
  }

  const plan = p.plan_id ? await getPlanById(env, p.plan_id) : null;
  const durationMinutes = plan ? Number(plan.duration_minutes) : 43200;

  const ts = now();
  // Atomic status transition first to prevent concurrent double-issuance
  const upd = await env.DB.prepare(
    "UPDATE payments SET status='paid', provider_payment_id=COALESCE(NULLIF(?,''), provider_payment_id), review_note=?, updated_at=? WHERE id=? AND status='pending'"
  )
    .bind(providerPaymentId, note, ts, p.id)
    .run();

  if (!upd.meta?.changes) {
    const race = await env.DB.prepare('SELECT key_code FROM payments WHERE id=?').bind(p.id).first();
    return { ok: true, alreadyPaid: true, keyCode: race?.key_code || null };
  }

  const key = await issueKey(env, {
    kind: 'paid',
    planId: p.plan_id,
    visitorId: p.visitor_id,
    paymentId: p.id,
    durationMinutes,
    source: p.provider,
    note,
  });

  await env.DB.prepare('UPDATE payments SET key_code=? WHERE id=?').bind(key.code, p.id).run();

  await env.DB.prepare(
    'INSERT OR IGNORE INTO payment_events(payment_id,event_type,provider_event_id,payload_json,status,created_at) VALUES(?,?,?,?,?,?)'
  )
    .bind(p.id, eventType, providerEventId, JSON.stringify({ providerPaymentId, note }), 'processed', ts)
    .run();

  await logAudit(env, {
    actorType: 'system',
    actorId: p.provider,
    action: 'payment.completed',
    targetType: 'payment',
    targetId: String(p.id),
    details: { orderRef: p.order_ref, amountPaise: p.amount_paise },
  });

  // Notification failure must NEVER undo verified payment or key issuance
  await sendTelegramNotification(env, {
    visitorId: p.visitor_id,
    dedupeKey: `paid_key:${p.id}`,
    text: `✅ Your PAID key is ready!\n\n🔑 ${key.code}\nPlan: ${plan?.name || 'Paid Pass'}\nValidity: ${key.expires_at || 'Lifetime'}\n\nThank you for your purchase.`,
  });

  return { ok: true, keyCode: key.code, key };
}

export async function recoverRazorpayOrder(env, { visitorId, orderId }) {
  const p = await env.DB.prepare(
    "SELECT * FROM payments WHERE visitor_id=? AND (provider_order_id=? OR reference=? OR order_ref=?) AND provider='razorpay' LIMIT 1"
  )
    .bind(visitorId, orderId, orderId, orderId)
    .first();

  if (!p) return { ok: false, status: 404, reason: 'Order not found for your session.' };
  if (p.status === 'paid' && p.key_code) return { ok: true, keyCode: p.key_code };
  if (p.status !== 'pending') return { ok: false, status: 400, reason: `Order status is ${p.status}.` };

  const provider = getPaymentProvider('razorpay');
  const check = await provider.fetchOrderPaymentStatus({
    env,
    orderId: p.provider_order_id,
    minAmountPaise: p.amount_paise,
  });
  if (!check.ok) return { ok: false, status: 400, reason: check.reason };

  return await completeVerifiedPayment(env, {
    paymentId: p.id,
    providerPaymentId: check.paymentId,
    eventType: 'razorpay.recovered',
    providerEventId: `recover:${p.provider_order_id}`,
    note: 'Razorpay server recovery verified',
  });
}

export async function updatePaymentStatusAdmin(env, { paymentId, newStatus, note, actorId }) {
  const p = await env.DB.prepare("SELECT * FROM payments WHERE id=? AND status='pending'").bind(Number(paymentId)).first();
  if (!p) return { ok: false, reason: 'Pending payment not found.' };
  const ts = now();
  const upd = await env.DB.prepare(
    "UPDATE payments SET status=?, review_note=?, updated_at=? WHERE id=? AND status='pending'"
  )
    .bind(newStatus, String(note || '').slice(0, 160), ts, p.id)
    .run();
  if (!upd.meta?.changes) return { ok: false, reason: 'Payment already processed.' };

  await env.DB.prepare(
    'INSERT INTO payment_events(payment_id,event_type,payload_json,status,created_at) VALUES(?,?,?,?,?)'
  )
    .bind(p.id, `admin.${newStatus}`, JSON.stringify({ actorId, note }), 'processed', ts)
    .run();

  await logAudit(env, {
    actorType: 'admin',
    actorId,
    action: `payment.${newStatus}`,
    targetType: 'payment',
    targetId: String(p.id),
    details: { reference: p.reference, note },
  });

  await sendTelegramNotification(env, {
    visitorId: p.visitor_id,
    dedupeKey: `pay_${newStatus}:${p.id}`,
    text: `❌ Your payment (${p.reference}) was marked as ${newStatus.toUpperCase()}.\n${note ? `Note: ${note}` : ''}`,
  });

  return { ok: true };
}
