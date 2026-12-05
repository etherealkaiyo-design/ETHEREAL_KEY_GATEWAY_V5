import { now } from '../security.js';

export async function logAudit(
  env,
  { actorType = 'system', actorId = '', action, targetType = '', targetId = '', details = {}, ip = '' }
) {
  try {
    await env.DB.prepare(
      'INSERT INTO audit_logs(actor_type,actor_id,action,target_type,target_id,details_json,ip,created_at) VALUES(?,?,?,?,?,?,?,?)'
    )
      .bind(
        String(actorType).slice(0, 32),
        String(actorId).slice(0, 80),
        String(action).slice(0, 80),
        String(targetType).slice(0, 40),
        String(targetId).slice(0, 80),
        JSON.stringify(details || {}).slice(0, 1000),
        String(ip).slice(0, 64),
        now()
      )
      .run();
  } catch (e) {
    console.error(JSON.stringify({ level: 'warn', msg: 'audit_log_failed', action, err: e?.message }));
  }
}
