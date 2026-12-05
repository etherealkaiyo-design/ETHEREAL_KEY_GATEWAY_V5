import { now } from './security.js';

export async function getSetting(env, key, defaultVal = '') {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key=?').bind(key).first();
  return row?.value ?? defaultVal;
}

export async function setSetting(env, key, value) {
  await env.DB.prepare(
    'INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at'
  )
    .bind(key, String(value), now())
    .run();
}

export async function getAllSettings(env) {
  const rows = (await env.DB.prepare('SELECT key,value FROM settings').all()).results || [];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function ensureVisitor(env, visitorId) {
  const ts = now();
  await env.DB.prepare(
    'INSERT INTO visitors(id,created_at,last_seen_at) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET last_seen_at=excluded.last_seen_at'
  )
    .bind(visitorId, ts, ts)
    .run();
}

export async function rateLimit(env, bucket, limit = 20, periodSeconds = 60) {
  const w = Math.floor(Date.now() / 1000 / periodSeconds);
  await env.DB.prepare('DELETE FROM rate_limits WHERE window < ?').bind(w - 15).run();
  await env.DB.prepare(
    'INSERT INTO rate_limits(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket,window) DO UPDATE SET hits=hits+1'
  )
    .bind(bucket, w)
    .run();
  const row = await env.DB.prepare('SELECT hits FROM rate_limits WHERE bucket=? AND window=?').bind(bucket, w).first();
  return (row?.hits || 0) <= limit;
}
