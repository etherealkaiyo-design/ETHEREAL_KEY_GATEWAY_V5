import { getSetting } from '../db.js';
import { getProviderAdapter } from '../providers/index.js';
import { b64u, now, sha256hex } from '../security.js';
import { logAudit } from './audit-service.js';

export async function getVisitorStageProgress(env, visitorId) {
  const stages =
    (
      await env.DB.prepare(
        'SELECT * FROM verification_stages WHERE active=1 ORDER BY sort_order ASC, id ASC'
      ).all()
    ).results || [];
  const vers =
    (await env.DB.prepare('SELECT * FROM verifications WHERE visitor_id=?').bind(visitorId).all()).results || [];
  const verMap = Object.fromEntries(vers.map((v) => [v.stage_id, v]));

  let previousAllVerified = true;
  const enriched = stages.map((st, idx) => {
    const v = verMap[st.id];
    const isVerified = v?.status === 'verified';
    let uiStatus = 'locked';
    if (isVerified) {
      uiStatus = 'verified';
    } else if (previousAllVerified) {
      uiStatus = v?.status === 'pending' ? 'pending' : v?.status === 'failed' ? 'failed' : 'ready';
    }
    if (!isVerified) previousAllVerified = false;
    return {
      ...st,
      index: idx + 1,
      uiStatus,
      verification: v || null,
    };
  });

  const verifiedCount = enriched.filter((s) => s.uiStatus === 'verified').length;
  return {
    stages: enriched,
    totalCount: enriched.length,
    verifiedCount,
    allVerified: enriched.length > 0 && verifiedCount === enriched.length,
  };
}

export async function startStageSession(env, { visitorId, stageId, baseUrl }) {
  const progress = await getVisitorStageProgress(env, visitorId);
  const stage = progress.stages.find((s) => s.id === Number(stageId));
  if (!stage) return { ok: false, status: 404, reason: 'Verification stage not found or inactive.' };
  if (stage.uiStatus === 'locked') {
    return { ok: false, status: 403, reason: 'Complete the previous verification stage first.' };
  }
  if (stage.uiStatus === 'verified') {
    return { ok: false, status: 409, reason: 'This stage is already verified.' };
  }

  const providerConfig = stage.provider_id
    ? await env.DB.prepare('SELECT * FROM provider_configs WHERE id=?').bind(stage.provider_id).first()
    : null;
  const adapter = getProviderAdapter(stage, providerConfig);

  const sessionId = crypto.randomUUID();
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = b64u(nonceBytes);
  const rawToken = b64u(crypto.getRandomValues(new Uint8Array(24)));
  const tokenHash = await sha256hex(rawToken);

  const ttlMinutes = Math.max(5, Number(await getSetting(env, 'verification_session_ttl_minutes', '30')));
  const ts = now();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60000).toISOString();

  const redirectUrl = adapter.getRedirectUrl({ visitorId, sessionId, nonce, baseUrl });
  if (!redirectUrl) {
    await env.DB.prepare(
      "UPDATE verification_stages SET last_health_status='error', last_error='Invalid destination URL', updated_at=? WHERE id=?"
    )
      .bind(ts, stage.id)
      .run();
    return { ok: false, status: 400, reason: 'Stage destination URL is invalid.' };
  }

  await env.DB.prepare(
    "INSERT INTO verification_sessions(id,visitor_id,stage_id,session_token_hash,nonce,status,verification_method,started_at,expires_at) VALUES(?,?,?,?,?,'pending',?,?,?)"
  )
    .bind(sessionId, visitorId, stage.id, tokenHash, nonce, stage.verification_mode, ts, expiresAt)
    .run();

  await env.DB.prepare(
    "INSERT INTO verifications(visitor_id,stage_id,session_id,status,method,started_at) VALUES(?,?,?,'pending',?,?) ON CONFLICT(visitor_id,stage_id) DO UPDATE SET session_id=excluded.session_id, status='pending', started_at=excluded.started_at"
  )
    .bind(visitorId, stage.id, sessionId, stage.verification_mode, ts)
    .run();

  return { ok: true, redirectUrl, sessionId, nonce };
}

export async function verifyStageByConfirmOrApi(env, { visitorId, stageId }) {
  const progress = await getVisitorStageProgress(env, visitorId);
  const stage = progress.stages.find((s) => s.id === Number(stageId));
  if (!stage) return { ok: false, status: 404, reason: 'Stage not found.' };
  if (stage.uiStatus === 'locked') return { ok: false, status: 403, reason: 'Previous stage must be verified first.' };
  if (stage.uiStatus === 'verified') return { ok: true, alreadyVerified: true };

  if (stage.verification_mode === 'callback') {
    return { ok: false, status: 400, reason: 'This stage is verified automatically via provider callback.' };
  }

  const session = await env.DB.prepare(
    'SELECT * FROM verification_sessions WHERE visitor_id=? AND stage_id=? ORDER BY started_at DESC LIMIT 1'
  )
    .bind(visitorId, stage.id)
    .first();

  if (!session) {
    return { ok: false, status: 400, reason: 'Please open the stage link first.' };
  }
  if (session.expires_at && Date.parse(session.expires_at) <= Date.now()) {
    await env.DB.prepare("UPDATE verification_sessions SET status='expired' WHERE id=?").bind(session.id).run();
    return { ok: false, status: 410, reason: 'Verification session expired. Please open the stage link again.' };
  }
  const retryLimit = Math.max(1, Number(stage.retry_limit || 3));
  if (Number(session.attempts || 0) >= retryLimit) {
    return { ok: false, status: 429, reason: 'Maximum verification attempts reached. Start the stage again.' };
  }

  const providerConfig = stage.provider_id
    ? await env.DB.prepare('SELECT * FROM provider_configs WHERE id=?').bind(stage.provider_id).first()
    : null;
  const adapter = getProviderAdapter(stage, providerConfig);

  const result = await adapter.verifyStatus({ stage, session, providerConfig, env });
  const ts = now();

  if (!result.ok) {
    await env.DB.prepare('UPDATE verification_sessions SET attempts=attempts+1, last_error=? WHERE id=?')
      .bind(String(result.reason || 'Verification failed').slice(0, 200), session.id)
      .run();
    if (stage.verification_mode === 'api') {
      await env.DB.prepare(
        "UPDATE verification_stages SET last_health_status='error', last_error=?, updated_at=? WHERE id=?"
      )
        .bind(String(result.reason || '').slice(0, 200), ts, stage.id)
        .run();
    }
    await logAudit(env, {
      actorType: 'visitor',
      actorId: visitorId,
      action: 'verification.failed',
      targetType: 'stage',
      targetId: String(stage.id),
      details: { mode: stage.verification_mode, reason: result.reason },
    });
    return { ok: false, status: 400, reason: result.reason };
  }

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE verification_sessions SET status='verified', verification_method=?, provider_ref=?, verified_at=? WHERE id=? AND status='pending'"
    ).bind(result.method || stage.verification_mode, result.providerRef || '', ts, session.id),
    env.DB.prepare(
      "UPDATE verifications SET status='verified', method=?, verified_at=? WHERE visitor_id=? AND stage_id=?"
    ).bind(result.method || stage.verification_mode, ts, visitorId, stage.id),
    env.DB.prepare(
      "UPDATE verification_stages SET last_health_status='healthy', last_error='', updated_at=? WHERE id=?"
    ).bind(ts, stage.id),
  ]);

  await logAudit(env, {
    actorType: 'visitor',
    actorId: visitorId,
    action: 'verification.passed',
    targetType: 'stage',
    targetId: String(stage.id),
    details: { method: result.method || stage.verification_mode },
  });

  return { ok: true };
}

export async function verifyStageByCallback(env, { req, payload }) {
  let session = null;
  if (payload?.session_id) {
    session = await env.DB.prepare('SELECT * FROM verification_sessions WHERE id=?')
      .bind(String(payload.session_id))
      .first();
  } else if (payload?.visitor && payload?.stage_id) {
    session = await env.DB.prepare(
      'SELECT * FROM verification_sessions WHERE visitor_id=? AND stage_id=? ORDER BY started_at DESC LIMIT 1'
    )
      .bind(String(payload.visitor), Number(payload.stage_id))
      .first();
  }

  const stageId = session?.stage_id || Number(payload?.stage_id || 0);
  const stage = stageId
    ? await env.DB.prepare('SELECT * FROM verification_stages WHERE id=? AND active=1').bind(stageId).first()
    : null;
  if (!stage) {
    return { ok: false, status: 404, reason: 'Verification stage not found.' };
  }

  const providerConfig = stage.provider_id
    ? await env.DB.prepare('SELECT * FROM provider_configs WHERE id=?').bind(stage.provider_id).first()
    : null;
  const adapter = getProviderAdapter({ ...stage, verification_mode: 'callback' }, providerConfig);

  const check = await adapter.verifyCallback({ req, payload, stage, session, env });
  const ts = now();

  if (!check.ok) {
    await logAudit(env, {
      actorType: 'provider',
      actorId: String(stage.provider_type || 'callback'),
      action: 'verification.callback_rejected',
      targetType: 'stage',
      targetId: String(stage.id),
      details: { reason: check.reason },
    });
    return { ok: false, status: check.status || 400, reason: check.reason };
  }

  const upd = await env.DB.prepare(
    "UPDATE verification_sessions SET status='verified', verification_method='callback', provider_ref=?, verified_at=? WHERE id=? AND status='pending'"
  )
    .bind(check.providerRef || '', ts, session.id)
    .run();

  if (!upd.meta?.changes) {
    return { ok: false, status: 409, reason: 'Verification session already completed (replay blocked).' };
  }

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO verifications(visitor_id,stage_id,session_id,status,method,started_at,verified_at) VALUES(?,?,?,'verified','callback',?,?) ON CONFLICT(visitor_id,stage_id) DO UPDATE SET status='verified', method='callback', verified_at=excluded.verified_at"
    ).bind(session.visitor_id, stage.id, session.id, session.started_at, ts),
    env.DB.prepare(
      "UPDATE verification_stages SET last_health_status='healthy', last_error='', updated_at=? WHERE id=?"
    ).bind(ts, stage.id),
  ]);

  await logAudit(env, {
    actorType: 'provider',
    actorId: String(stage.provider_type || 'callback'),
    action: 'verification.callback_verified',
    targetType: 'stage',
    targetId: String(stage.id),
    details: { visitorId: session.visitor_id, sessionId: session.id },
  });

  return { ok: true, visitorId: session.visitor_id, stageId: stage.id };
}

export async function testStageProvider(env, stageId) {
  const stage = await env.DB.prepare('SELECT * FROM verification_stages WHERE id=?').bind(Number(stageId)).first();
  if (!stage) return { ok: false, status: 'error', message: 'Stage not found.' };
  const providerConfig = stage.provider_id
    ? await env.DB.prepare('SELECT * FROM provider_configs WHERE id=?').bind(stage.provider_id).first()
    : null;
  const adapter = getProviderAdapter(stage, providerConfig);
  const res = await adapter.testConfiguration({ stage, providerConfig, env });
  const ts = now();
  await env.DB.prepare(
    'UPDATE verification_stages SET last_health_status=?, last_error=?, last_tested_at=?, updated_at=? WHERE id=?'
  )
    .bind(res.status, res.ok ? '' : res.message.slice(0, 200), ts, ts, stage.id)
    .run();
  return res;
}
