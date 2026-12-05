import { getSetting } from '../db.js';
import { now } from '../security.js';
import { logAudit } from './audit-service.js';

export function generateKeyCode(kind = 'free') {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  const prefix = kind === 'paid' ? 'EKP-' : 'EKF-';
  return (
    prefix +
    [...a]
      .map((x) => x.toString(16).padStart(2, '0').toUpperCase())
      .join('')
      .match(/.{1,4}/g)
      .join('-')
  );
}

export function computeExpiry(minutes) {
  const m = Number(minutes);
  return !Number.isFinite(m) || m <= 0 ? null : new Date(Date.now() + Math.max(1, m) * 60000).toISOString();
}

export async function issueKey(
  env,
  { kind = 'free', planId = null, visitorId, paymentId = null, durationMinutes = 1440, source = 'gateway', note = '' }
) {
  const normalizedKind = kind === 'paid' ? 'paid' : 'free';
  const code = generateKeyCode(normalizedKind);
  const expiresAt = computeExpiry(durationMinutes);
  const ts = now();

  const res = await env.DB.prepare(
    "INSERT INTO keys(code,kind,plan_id,visitor_id,payment_id,status,source,expires_at,note,created_at) VALUES(?,?,?,?,?,'active',?,?,?,?)"
  )
    .bind(code, normalizedKind, planId, visitorId, paymentId, source, expiresAt, String(note || '').slice(0, 200), ts)
    .run();

  const id = res.meta?.last_row_id || null;
  await logAudit(env, {
    actorType: source === 'admin' ? 'admin' : 'system',
    actorId: visitorId,
    action: 'key.issued',
    targetType: 'key',
    targetId: String(id || ''),
    details: { kind: normalizedKind, source, planId, expiresAt },
  });

  return { id, code, kind: normalizedKind, status: 'active', expires_at: expiresAt, plan_id: planId };
}

export async function issueFreeKeyAtomic(env, { visitorId, planId = null, durationMinutes = 1440, cooldownMinutes = 0, maxActive = 1 }) {
  const ts = now();
  const activeRows =
    (
      await env.DB.prepare(
        "SELECT * FROM keys WHERE visitor_id=? AND kind='free' AND status='active' AND (expires_at IS NULL OR expires_at>?) ORDER BY id ASC"
      )
        .bind(visitorId, ts)
        .all()
    ).results || [];

  if (activeRows.length >= Math.max(1, Number(maxActive || 1))) {
    return { status: 'reused', key: activeRows[activeRows.length - 1] };
  }

  if (cooldownMinutes > 0) {
    const latest = await env.DB.prepare(
      "SELECT created_at FROM keys WHERE visitor_id=? AND kind='free' ORDER BY id DESC LIMIT 1"
    )
      .bind(visitorId)
      .first();
    if (latest?.created_at) {
      const elapsedMin = (Date.now() - Date.parse(latest.created_at)) / 60000;
      if (Number.isFinite(elapsedMin) && elapsedMin < cooldownMinutes) {
        return { status: 'cooldown', retryAfterMinutes: Math.ceil(cooldownMinutes - elapsedMin) };
      }
    }
  }

  const created = await issueKey(env, {
    kind: 'free',
    planId,
    visitorId,
    durationMinutes,
    source: 'free_verification',
  });

  // Concurrent issuance guard: keep earliest canonical active free keys up to maxActive
  const checkRows =
    (
      await env.DB.prepare(
        "SELECT * FROM keys WHERE visitor_id=? AND kind='free' AND status='active' AND (expires_at IS NULL OR expires_at>?) ORDER BY id ASC"
      )
        .bind(visitorId, ts)
        .all()
    ).results || [];

  const limit = Math.max(1, Number(maxActive || 1));
  if (checkRows.length > limit) {
    const extras = checkRows.slice(limit).map((r) => r.id);
    await env.DB.batch(extras.map((id) => env.DB.prepare('DELETE FROM keys WHERE id=?').bind(id)));
    return { status: 'reused', key: checkRows[0] };
  }

  return { status: 'issued', key: created };
}

export async function verifyKeyApi(env, rawCode, rawDeviceId = '') {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { status: 400, body: { valid: false, reason: 'missing_key' } };

  const k = await env.DB.prepare('SELECT * FROM keys WHERE code=?').bind(code).first();
  if (!k) return { status: 401, body: { valid: false, reason: 'invalid_key' } };
  if (k.status === 'revoked') return { status: 401, body: { valid: false, reason: 'revoked' } };
  if (k.status === 'suspended') return { status: 403, body: { valid: false, reason: 'suspended' } };
  if (k.status === 'expired' || (k.expires_at && Date.parse(k.expires_at) <= Date.now())) {
    if (k.status === 'active') {
      await env.DB.prepare("UPDATE keys SET status='expired' WHERE id=? AND status='active'").bind(k.id).run();
    }
    return { status: 401, body: { valid: false, reason: 'expired' } };
  }

  const deviceId = String(rawDeviceId || '').trim().slice(0, 128);
  const hwidEnabled = (await getSetting(env, 'hwid_lock_enabled', '1')) === '1';

  if (hwidEnabled && deviceId) {
    if (!k.device_id) {
      await env.DB.prepare(
        "UPDATE keys SET device_id=?, last_verified_at=? WHERE id=? AND (device_id IS NULL OR device_id='')"
      )
        .bind(deviceId, now(), k.id)
        .run();
      const updated = await env.DB.prepare('SELECT device_id FROM keys WHERE id=?').bind(k.id).first();
      if (updated?.device_id && updated.device_id !== deviceId) {
        return { status: 403, body: { valid: false, reason: 'device_mismatch' } };
      }
    } else if (k.device_id !== deviceId) {
      return { status: 403, body: { valid: false, reason: 'device_mismatch' } };
    } else {
      await env.DB.prepare('UPDATE keys SET last_verified_at=? WHERE id=?').bind(now(), k.id).run();
    }
  } else {
    await env.DB.prepare('UPDATE keys SET last_verified_at=? WHERE id=?').bind(now(), k.id).run();
  }

  return {
    status: 200,
    body: {
      valid: true,
      type: k.kind,
      expires_at: k.expires_at,
      device_bound: Boolean(deviceId || k.device_id),
    },
  };
}

export async function revokeKey(env, idOrCode, { reason = 'Revoked by admin', actorId = 'admin', ip = '' } = {}) {
  const ts = now();
  const isId = typeof idOrCode === 'number' || /^\d+$/.test(String(idOrCode));
  const res = isId
    ? await env.DB.prepare("UPDATE keys SET status='revoked', revoked_at=?, revoke_reason=? WHERE id=? AND status='active'")
        .bind(ts, String(reason).slice(0, 160), Number(idOrCode))
        .run()
    : await env.DB.prepare("UPDATE keys SET status='revoked', revoked_at=?, revoke_reason=? WHERE code=? AND status='active'")
        .bind(ts, String(reason).slice(0, 160), String(idOrCode).trim().toUpperCase())
        .run();

  if (res.meta?.changes) {
    await logAudit(env, {
      actorType: 'admin',
      actorId,
      action: 'key.revoked',
      targetType: 'key',
      targetId: String(idOrCode),
      details: { reason },
      ip,
    });
  }
  return Boolean(res.meta?.changes);
}

export async function restoreKey(env, keyId, { actorId = 'admin', ip = '' } = {}) {
  const k = await env.DB.prepare('SELECT * FROM keys WHERE id=?').bind(Number(keyId)).first();
  if (!k) return { ok: false, reason: 'Key not found.' };
  if (k.status !== 'revoked' && k.status !== 'suspended') {
    return { ok: false, reason: 'Only revoked or suspended keys can be restored.' };
  }
  if (k.expires_at && Date.parse(k.expires_at) <= Date.now()) {
    return { ok: false, reason: 'Cannot restore an expired key.' };
  }
  if (k.payment_id) {
    const pay = await env.DB.prepare('SELECT status FROM payments WHERE id=?').bind(k.payment_id).first();
    if (pay && pay.status !== 'paid') {
      return { ok: false, reason: `Cannot restore key because payment status is '${pay.status}'.` };
    }
  }
  await env.DB.prepare("UPDATE keys SET status='active', revoked_at=NULL, revoke_reason='' WHERE id=?").bind(k.id).run();
  await logAudit(env, {
    actorType: 'admin',
    actorId,
    action: 'key.restored',
    targetType: 'key',
    targetId: String(k.id),
    ip,
  });
  return { ok: true };
}

export async function resetKeyDevice(env, code, { visitorId = null, isAdmin = false, maxResets = 2 } = {}) {
  const clean = String(code || '').trim().toUpperCase();
  const k = await env.DB.prepare('SELECT * FROM keys WHERE code=?').bind(clean).first();
  if (!k) return { ok: false, reason: 'Key not found.' };
  if (!isAdmin && visitorId && k.visitor_id !== visitorId) {
    return { ok: false, reason: 'This key does not belong to your account.' };
  }
  if (k.status !== 'active') return { ok: false, reason: 'Only active keys can be reset.' };
  if (!k.device_id) return { ok: false, reason: 'This key is not currently bound to any device.' };
  if (!isAdmin && Number(k.device_resets || 0) >= Number(maxResets)) {
    return { ok: false, reason: `Maximum self-service device resets (${maxResets}) reached.` };
  }
  await env.DB.prepare('UPDATE keys SET device_id=NULL, device_resets=COALESCE(device_resets,0)+1 WHERE id=?')
    .bind(k.id)
    .run();
  return { ok: true, code: k.code, resets_used: Number(k.device_resets || 0) + 1 };
}

export async function getGatewayStats(env) {
  const ts = now();
  const [total, active, expired, revoked, freeK, paidK, totalPay, pendingPay, paidPay, stages, visitors] =
    await Promise.all([
      env.DB.prepare('SELECT COUNT(*) n FROM keys').first(),
      env.DB.prepare("SELECT COUNT(*) n FROM keys WHERE status='active' AND (expires_at IS NULL OR expires_at>?)").bind(ts).first(),
      env.DB.prepare("SELECT COUNT(*) n FROM keys WHERE status='expired' OR (status='active' AND expires_at IS NOT NULL AND expires_at<=?)").bind(ts).first(),
      env.DB.prepare("SELECT COUNT(*) n FROM keys WHERE status='revoked'").first(),
      env.DB.prepare("SELECT COUNT(*) n FROM keys WHERE kind='free'").first(),
      env.DB.prepare("SELECT COUNT(*) n FROM keys WHERE kind='paid'").first(),
      env.DB.prepare('SELECT COUNT(*) n FROM payments').first(),
      env.DB.prepare("SELECT COUNT(*) n FROM payments WHERE status='pending'").first(),
      env.DB.prepare("SELECT COUNT(*) n FROM payments WHERE status='paid'").first(),
      env.DB.prepare('SELECT COUNT(*) n FROM verification_stages WHERE active=1').first(),
      env.DB.prepare('SELECT COUNT(*) n FROM visitors').first(),
    ]);

  return {
    totalKeys: total?.n || 0,
    activeKeys: active?.n || 0,
    expiredKeys: expired?.n || 0,
    revokedKeys: revoked?.n || 0,
    freeKeys: freeK?.n || 0,
    paidKeys: paidK?.n || 0,
    totalPayments: totalPay?.n || 0,
    pendingPayments: pendingPay?.n || 0,
    paidPayments: paidPay?.n || 0,
    activeStages: stages?.n || 0,
    visitors: visitors?.n || 0,
  };
}
