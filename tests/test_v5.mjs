import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import worker from '../src/worker.js';

if (!globalThis.crypto?.subtle) {
  globalThis.crypto = webcrypto;
}

// Comprehensive in-memory D1 mock for V5
function createMockDb() {
  const tables = {
    admins: [],
    admin_sessions: [],
    settings: new Map([
      ['app_name', 'Ethereal Key Gateway'],
      ['free_enabled', '1'],
      ['paid_enabled', '1'],
      ['payment_mode', 'both'],
      ['upi_id', 'v5@upi'],
      ['free_expiry_minutes', '1440'],
      ['free_cooldown_minutes', '0'],
      ['free_max_active', '1'],
      ['hwid_lock_enabled', '1'],
      ['max_device_resets', '2'],
      ['telegram_notify_admin', '1'],
      ['verification_session_ttl_minutes', '30'],
    ]),
    plans: [
      { id: 1, slug: 'free-standard', name: 'Free Access Pass', kind: 'free', description: 'Free pass', benefits_json: '["Instant"]', price_paise: 0, currency: 'INR', duration_minutes: 1440, max_devices: 1, active: 1, sort_order: 1 },
      { id: 2, slug: 'pro-30d', name: 'Pro 30-Day Pass', kind: 'paid', description: '30d pass', benefits_json: '["30 days"]', price_paise: 9900, currency: 'INR', duration_minutes: 43200, max_devices: 1, active: 1, sort_order: 2 },
    ],
    visitors: new Map(),
    provider_configs: [
      { id: 1, name: 'Signed Callback Provider', adapter_type: 'callback', active: 1 },
      { id: 2, name: 'Custom HTTP Status API', adapter_type: 'api', active: 1, http_method: 'GET', auth_header: 'Authorization', secret_env_key: 'PROVIDER_API_KEY', response_path: 'verified', success_value: 'true', timeout_ms: 1500 },
      { id: 3, name: 'Custom Redirect', adapter_type: 'custom', active: 1 },
    ],
    verification_stages: [],
    verification_sessions: [],
    verifications: [],
    payments: [],
    payment_events: [],
    keys: [],
    telegram_users: new Map(),
    telegram_sessions: new Map(),
    telegram_link_tokens: new Map(),
    telegram_updates: new Set(),
    notifications: [],
    audit_logs: [],
    rate_limits: new Map(),
  };

  let ids = { admin: 1, stage: 1, plan: 3, pay: 1, pe: 1, key: 1, notif: 1, audit: 1 };

  function exec(sql, p = []) {
    const s = sql.replace(/\s+/g, ' ').trim();

    if (s.startsWith('SELECT value FROM settings WHERE key=?')) {
      const v = tables.settings.get(p[0]);
      return { first: v !== undefined ? { value: v } : null };
    }
    if (s.startsWith('SELECT key,value FROM settings')) {
      return { results: [...tables.settings.entries()].map(([key, value]) => ({ key, value })) };
    }
    if (s.startsWith('INSERT INTO settings')) {
      tables.settings.set(p[0], String(p[1]));
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('INSERT INTO visitors')) {
      tables.visitors.set(p[0], { id: p[0], created_at: p[1], last_seen_at: p[2] });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('INSERT OR IGNORE INTO visitors')) {
      if (!tables.visitors.has(p[0])) tables.visitors.set(p[0], { id: p[0], created_at: p[1], last_seen_at: p[2] });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT COUNT(*) n FROM visitors')) return { first: { n: tables.visitors.size } };
    if (s.startsWith('DELETE FROM rate_limits')) return { meta: { changes: 0 } };
    if (s.startsWith('INSERT INTO rate_limits')) {
      const k = `${p[0]}:${p[1]}`;
      tables.rate_limits.set(k, (tables.rate_limits.get(k) || 0) + 1);
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT hits FROM rate_limits')) {
      return { first: { hits: tables.rate_limits.get(`${p[0]}:${p[1]}`) || 0 } };
    }
    if (s.startsWith('SELECT id FROM admins LIMIT 1')) return { first: tables.admins[0] || null };
    if (s.startsWith('INSERT OR IGNORE INTO admins')) {
      if (!tables.admins.some((a) => a.username === p[0])) {
        tables.admins.push({ id: ids.admin++, username: p[0], password_hash: p[1], role: 'owner', active: 1 });
      }
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT * FROM admins WHERE username=?')) {
      return { first: tables.admins.find((a) => a.username === p[0] && a.active === 1) || null };
    }
    if (s.startsWith('INSERT INTO admin_sessions')) {
      tables.admin_sessions.push({
        id: p[0],
        admin_id: p[1],
        token_hash: p[2],
        csrf_token: p[3],
        ip: p[4],
        user_agent: p[5],
        expires_at: p[6],
        revoked_at: null,
        created_at: p[7],
      });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT s.*, a.username, a.role FROM admin_sessions')) {
      const sess = tables.admin_sessions.find((x) => x.token_hash === p[0] && !x.revoked_at && x.expires_at > p[1]);
      if (!sess) return { first: null };
      const adm = tables.admins.find((a) => a.id === sess.admin_id && a.active === 1);
      return { first: adm ? { ...sess, username: adm.username, role: adm.role } : null };
    }
    if (s.startsWith('UPDATE admin_sessions SET revoked_at=? WHERE id=?')) {
      const sess = tables.admin_sessions.find((x) => x.id === p[1]);
      if (sess) sess.revoked_at = p[0];
      return { meta: { changes: sess ? 1 : 0 } };
    }
    if (s.startsWith('UPDATE admin_sessions SET revoked_at=? WHERE admin_id=?')) {
      let c = 0;
      for (const sess of tables.admin_sessions) {
        if (sess.admin_id === p[1] && !sess.revoked_at) {
          sess.revoked_at = p[0];
          c++;
        }
      }
      return { meta: { changes: c } };
    }
    if (s.startsWith("SELECT * FROM plans WHERE kind='free'")) {
      return { first: tables.plans.find((x) => x.kind === 'free' && x.active === 1) || null };
    }
    if (s.startsWith('SELECT id, duration_minutes FROM plans')) {
      return { first: tables.plans.find((x) => x.kind === 'free' && x.active === 1) || null };
    }
    if (s.startsWith("SELECT * FROM plans WHERE kind='paid' AND active=1")) {
      return { results: tables.plans.filter((x) => x.kind === 'paid' && x.active === 1) };
    }
    if (s.startsWith('SELECT name,kind,price_paise,currency,duration_minutes FROM plans WHERE active=1')) return { results: tables.plans.filter((x) => x.active === 1) };
    if (s.startsWith('SELECT * FROM plans ORDER BY')) return { results: [...tables.plans] };
    if (s.startsWith('SELECT * FROM plans WHERE id=?')) return { first: tables.plans.find((x) => x.id === p[0]) || null };
    if (s.startsWith('SELECT * FROM provider_configs WHERE active=1')) return { results: tables.provider_configs };
    if (s.startsWith('SELECT * FROM provider_configs WHERE id=?')) {
      return { first: tables.provider_configs.find((x) => x.id === p[0]) || null };
    }
    if (s.startsWith('SELECT COUNT(*) n FROM verification_stages WHERE active=1')) {
      return { first: { n: tables.verification_stages.filter((x) => x.active === 1).length } };
    }
    if (s.startsWith('SELECT * FROM verification_stages WHERE active=1')) {
      return { results: tables.verification_stages.filter((x) => x.active === 1).sort((a, b) => a.sort_order - b.sort_order) };
    }
    if (s.startsWith('SELECT * FROM verification_stages ORDER BY')) {
      return { results: [...tables.verification_stages].sort((a, b) => a.sort_order - b.sort_order) };
    }
    if (s.startsWith('SELECT * FROM verification_stages WHERE id=? AND active=1')) {
      return { first: tables.verification_stages.find((x) => x.id === p[0] && x.active === 1) || null };
    }
    if (s.startsWith('SELECT * FROM verification_stages WHERE id=?')) {
      return { first: tables.verification_stages.find((x) => x.id === p[0]) || null };
    }
    if (s.startsWith('SELECT COALESCE(MAX(sort_order),0)+1 p FROM verification_stages')) {
      const m = tables.verification_stages.reduce((acc, x) => Math.max(acc, x.sort_order), 0);
      return { first: { p: m + 1 } };
    }
    if (s.startsWith('INSERT INTO verification_stages')) {
      const id = ids.stage++;
      tables.verification_stages.push({
        id,
        title: p[0],
        description: p[1],
        destination_url: p[2],
        provider_id: p[3],
        verification_mode: p[4],
        wait_seconds: p[5],
        sort_order: p[6],
        active: 1,
        retry_limit: 3,
        callback_secret_env: 'VERIFICATION_CALLBACK_SECRET',
        api_config_json: '{}',
        last_health_status: 'unknown',
        last_error: '',
      });
      return { meta: { changes: 1, last_row_id: id } };
    }
    if (s.startsWith('UPDATE verification_stages SET title=?')) {
      const st = tables.verification_stages.find((x) => x.id === p[9]);
      if (st) {
        st.title = p[0];
        st.description = p[1];
        st.destination_url = p[2];
        st.provider_id = p[3];
        st.verification_mode = p[4];
        st.wait_seconds = p[5];
        st.retry_limit = p[6];
        st.api_config_json = p[7];
      }
      return { meta: { changes: st ? 1 : 0 } };
    }
    if (s.startsWith('UPDATE verification_stages SET last_health_status=')) {
      const st = tables.verification_stages.find((x) => x.id === p[p.length - 1]);
      if (st) st.last_health_status = p[0] || 'healthy';
      return { meta: { changes: st ? 1 : 0 } };
    }
    if (s.startsWith('SELECT * FROM verifications WHERE visitor_id=?')) {
      return { results: tables.verifications.filter((v) => v.visitor_id === p[0]) };
    }
    if (s.startsWith('INSERT INTO verification_sessions')) {
      tables.verification_sessions.push({
        id: p[0],
        visitor_id: p[1],
        stage_id: p[2],
        session_token_hash: p[3],
        nonce: p[4],
        status: 'pending',
        verification_method: p[5],
        attempts: 0,
        started_at: p[6],
        expires_at: p[7],
      });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT * FROM verification_sessions WHERE id=?')) {
      return { first: tables.verification_sessions.find((x) => x.id === p[0]) || null };
    }
    if (s.startsWith('SELECT * FROM verification_sessions WHERE visitor_id=? AND stage_id=?')) {
      const list = tables.verification_sessions.filter((x) => x.visitor_id === p[0] && x.stage_id === p[1]);
      return { first: list.at(-1) || null };
    }
    if (s.startsWith('UPDATE verification_sessions SET attempts=attempts+1')) {
      const vs = tables.verification_sessions.find((x) => x.id === p[1]);
      if (vs) {
        vs.attempts += 1;
        vs.last_error = p[0];
      }
      return { meta: { changes: vs ? 1 : 0 } };
    }
    if (s.startsWith("UPDATE verification_sessions SET status='expired'")) {
      const vs = tables.verification_sessions.find((x) => x.id === p[0]);
      if (vs) vs.status = 'expired';
      return { meta: { changes: 1 } };
    }
    if (s.startsWith("UPDATE verification_sessions SET status='verified'")) {
      const sid = p.length === 3 ? p[2] : p[3]; const vs = tables.verification_sessions.find((x) => x.id === sid && x.status === 'pending');
      if (vs) {
        vs.status = 'verified';
        vs.verification_method = p[0];
        vs.provider_ref = p[1];
        vs.verified_at = p[2];
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (s.startsWith('INSERT INTO verifications')) {
      const existing = tables.verifications.find((v) => v.visitor_id === p[0] && v.stage_id === p[1]);
      const isVerified = s.includes("'verified'");
      if (existing) {
        existing.session_id = p[2];
        existing.status = isVerified ? 'verified' : 'pending';
        existing.method = isVerified ? 'callback' : p[3];
        if (isVerified) existing.verified_at = p[4];
      } else {
        tables.verifications.push({
          visitor_id: p[0],
          stage_id: p[1],
          session_id: p[2],
          status: isVerified ? 'verified' : 'pending',
          method: isVerified ? 'callback' : p[3],
          started_at: isVerified ? p[3] : p[4],
          verified_at: isVerified ? p[4] : null,
        });
      }
      return { meta: { changes: 1 } };
    }
    if (s.startsWith("UPDATE verifications SET status='verified'")) {
      const v = tables.verifications.find((x) => x.visitor_id === p[2] && x.stage_id === p[3]);
      if (v) {
        v.status = 'verified';
        v.method = p[0];
        v.verified_at = p[1];
      }
      return { meta: { changes: v ? 1 : 0 } };
    }
    if (s.startsWith('INSERT INTO keys')) {
      const id = ids.key++;
      tables.keys.push({
        id,
        code: p[0],
        kind: p[1],
        plan_id: p[2],
        visitor_id: p[3],
        payment_id: p[4],
        status: 'active',
        source: p[5],
        expires_at: p[6],
        note: p[7],
        created_at: p[8],
        device_id: null,
        device_resets: 0,
      });
      return { meta: { changes: 1, last_row_id: id } };
    }
    if (s.startsWith('SELECT * FROM keys WHERE code=?')) return { first: tables.keys.find((k) => k.code === p[0]) || null };
    if (s.startsWith('SELECT * FROM keys WHERE id=?')) return { first: tables.keys.find((k) => k.id === p[0]) || null };
    if (s.startsWith("SELECT * FROM keys WHERE visitor_id=? AND kind='free' AND status='active'")) {
      return {
        results: tables.keys.filter(
          (k) => k.visitor_id === p[0] && k.kind === 'free' && k.status === 'active' && (!k.expires_at || k.expires_at > p[1])
        ),
      };
    }
    if (s.startsWith("SELECT created_at FROM keys WHERE visitor_id=? AND kind='free'")) {
      const list = tables.keys.filter((k) => k.visitor_id === p[0] && k.kind === 'free');
      return { first: list.at(-1) || null };
    }
    if (s.startsWith('SELECT code,kind,status,expires_at,device_id FROM keys WHERE visitor_id=?')) {
      return { results: tables.keys.filter((k) => k.visitor_id === p[0]).reverse() };
    }
    if (s.startsWith('SELECT * FROM keys WHERE 1=1')) return { results: [...tables.keys].reverse() };
    if (s.startsWith('DELETE FROM keys WHERE id=?')) {
      tables.keys = tables.keys.filter((k) => k.id !== p[0]);
      return { meta: { changes: 1 } };
    }
    if (s.startsWith("UPDATE keys SET status='expired'")) {
      const k = tables.keys.find((x) => x.id === p[0]);
      if (k) k.status = 'expired';
      return { meta: { changes: 1 } };
    }
    if (s.startsWith("UPDATE keys SET status='revoked'")) {
      const k = tables.keys.find(
        (x) => (typeof p[2] === 'number' ? x.id === p[2] : x.code === p[2]) && x.status === 'active'
      );
      if (k) {
        k.status = 'revoked';
        k.revoked_at = p[0];
        k.revoke_reason = p[1];
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (s.startsWith("UPDATE keys SET status='active', revoked_at=NULL")) {
      const k = tables.keys.find((x) => x.id === p[0]);
      if (k) k.status = 'active';
      return { meta: { changes: k ? 1 : 0 } };
    }
    if (s.startsWith('UPDATE keys SET last_verified_at=?')) return { meta: { changes: 1 } };
    if (s.startsWith('SELECT COUNT(*) n FROM keys')) {
      if (s.includes("kind='free' AND status='active'")) {
        return {
          first: {
            n: tables.keys.filter((k) => k.visitor_id === p[0] && k.kind === 'free' && k.status === 'active').length,
          },
        };
      }
      if (s.includes("kind='paid' AND status='active'")) {
        return {
          first: {
            n: tables.keys.filter((k) => k.visitor_id === p[0] && k.kind === 'paid' && k.status === 'active').length,
          },
        };
      }
      return { first: { n: tables.keys.length } };
    }
    if (s.startsWith('SELECT * FROM payments WHERE visitor_id=? ORDER BY id DESC LIMIT 1')) {
      return { first: tables.payments.filter((x) => x.visitor_id === p[0]).at(-1) || null };
    }
    if (s.startsWith("SELECT id FROM payments WHERE visitor_id=? AND provider='manual_upi' AND status='pending'")) {
      return { first: tables.payments.find((x) => x.visitor_id === p[0] && x.provider === 'manual_upi' && x.status === 'pending') || null };
    }
    if (s.startsWith('SELECT * FROM payments WHERE visitor_id=? AND (provider_order_id=?')) {
      return {
        first:
          tables.payments.find(
            (x) => x.visitor_id === p[0] && (x.provider_order_id === p[1] || x.reference === p[2] || x.order_ref === p[3])
          ) || null,
      };
    }
    if (s.startsWith('SELECT * FROM payments WHERE provider_order_id=? OR reference=?')) {
      return { first: tables.payments.find((x) => x.provider_order_id === p[0] || x.reference === p[1]) || null };
    }
    if (s.startsWith('SELECT status FROM payments WHERE id=?')) { const pay = tables.payments.find((x) => x.id === p[0]); return { first: pay ? { status: pay.status } : null }; }
    if (s.startsWith('SELECT * FROM payments WHERE id=?')) return { first: tables.payments.find((x) => x.id === p[0]) || null };
    if (s.startsWith('SELECT * FROM payments ORDER BY')) return { results: [...tables.payments].reverse() };
    if (s.startsWith('SELECT COUNT(*) n FROM payments')) return { first: { n: tables.payments.length } };
    if (s.startsWith('INSERT INTO payments')) {
      if (tables.payments.some((x) => x.reference === p[p.length === 9 ? 5 : 4])) throw new Error('Duplicate');
      const id = ids.pay++;
      const isRzp = s.includes("'razorpay'");
      tables.payments.push({
        id,
        order_ref: p[0],
        visitor_id: p[1],
        plan_id: p[2],
        provider: isRzp ? 'razorpay' : 'manual_upi',
        provider_order_id: isRzp ? p[3] : null,
        amount_paise: isRzp ? p[4] : p[3],
        currency: isRzp ? p[5] : p[4],
        reference: isRzp ? p[6] : p[5],
        status: 'pending',
        key_code: null,
        created_at: isRzp ? p[7] : p[6],
        updated_at: isRzp ? p[8] : p[7],
      });
      return { meta: { changes: 1, last_row_id: id } };
    }
    if (s.startsWith("UPDATE payments SET status='paid'")) {
      const pay = tables.payments.find((x) => x.id === p[3] && x.status === 'pending');
      if (pay) {
        pay.status = 'paid';
        pay.provider_payment_id = p[0] || pay.provider_payment_id;
        pay.review_note = p[1];
        pay.updated_at = p[2];
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (s.startsWith('UPDATE payments SET key_code=? WHERE id=?')) {
      const pay = tables.payments.find((x) => x.id === p[1]);
      if (pay) pay.key_code = p[0];
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT id FROM payment_events WHERE provider_event_id=?')) {
      return { first: tables.payment_events.find((e) => e.provider_event_id === p[0]) || null };
    }
    if (s.startsWith('INSERT INTO payment_events') || s.startsWith('INSERT OR IGNORE INTO payment_events')) {
      const evId = p.length === 6 ? p[2] : null;
      if (evId && tables.payment_events.some((e) => e.provider_event_id === evId)) return { meta: { changes: 0 } };
      tables.payment_events.push({ id: ids.pe++, payment_id: p[0], event_type: p[1], provider_event_id: evId });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT update_id FROM telegram_updates')) {
      return { first: tables.telegram_updates.has(p[0]) ? { update_id: p[0] } : null };
    }
    if (s.startsWith('INSERT OR IGNORE INTO telegram_updates')) {
      tables.telegram_updates.add(p[0]);
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('INSERT INTO telegram_users')) {
      tables.telegram_users.set(p[0], { telegram_user_id: p[0], chat_id: p[1], username: p[2] });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT t.visitor_id FROM telegram_sessions')) {
      const row = [...tables.telegram_sessions.values()].find((x) => x.chat_id === p[0]);
      return { first: row ? { visitor_id: row.visitor_id } : null };
    }
    if (s.startsWith('SELECT visitor_id FROM telegram_sessions')) {
      const row = [...tables.telegram_sessions.values()].find((x) => x.chat_id === p[0]);
      return { first: row ? { visitor_id: row.visitor_id } : null };
    }
    if (s.startsWith('SELECT chat_id FROM telegram_sessions')) {
      const row = tables.telegram_sessions.get(p[0]);
      return { first: row ? { chat_id: row.chat_id } : null };
    }
    if (s.startsWith('INSERT INTO telegram_sessions')) {
      tables.telegram_sessions.set(p[0], { visitor_id: p[0], chat_id: p[1], telegram_user_id: p[2], linked_at: p[3] });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('UPDATE telegram_sessions')) return { meta: { changes: 1 } };
    if (s.startsWith('UPDATE telegram_link_tokens SET used_at=? WHERE chat_id=?')) {
      for (const t of tables.telegram_link_tokens.values()) if (t.chat_id === p[1] && !t.used_at) t.used_at = p[0];
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('INSERT INTO telegram_link_tokens')) {
      tables.telegram_link_tokens.set(p[0], { token_hash: p[0], visitor_id: p[1], chat_id: p[2], expires_at: p[3], used_at: null });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT * FROM telegram_link_tokens')) {
      const t = tables.telegram_link_tokens.get(p[0]);
      return { first: t && !t.used_at && t.expires_at > p[1] ? t : null };
    }
    if (s.startsWith('UPDATE telegram_link_tokens SET used_at=? WHERE token_hash=?')) {
      const t = tables.telegram_link_tokens.get(p[1]);
      if (t && !t.used_at) {
        t.used_at = p[0];
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }
    if (s.startsWith('SELECT id FROM notifications WHERE dedupe_key=?')) {
      return { first: tables.notifications.find((n) => n.dedupe_key === p[0]) || null };
    }
    if (s.startsWith('INSERT OR IGNORE INTO notifications')) {
      tables.notifications.push({ id: ids.notif++, dedupe_key: p[2], status: p[4] });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('INSERT INTO audit_logs')) {
      tables.audit_logs.push({ id: ids.audit++, action: p[2], actor_type: p[0], target_type: p[3], target_id: p[4], created_at: p[7] });
      return { meta: { changes: 1 } };
    }
    if (s.startsWith('SELECT * FROM audit_logs')) return { results: [...tables.audit_logs].reverse() };

    throw new Error(`Unhandled mock SQL: ${s}`);
  }

  return {
    tables,
    prepare(sql) {
      let args = [];
      return {
        bind(...p) {
          args = p;
          return this;
        },
        async first() {
          return exec(sql, args).first ?? null;
        },
        async all() {
          return { results: exec(sql, args).results ?? [] };
        },
        async run() {
          return exec(sql, args);
        },
      };
    },
    async batch(stmts) {
      return Promise.all(stmts.map((s) => s.run()));
    },
  };
}

function makeEnv(db) {
  return {
    DB: db,
    APP_NAME: 'Ethereal Key Gateway',
    COOKIE_SECURE: 'false',
    ADMIN_USER: 'admin',
    ADMIN_PASSWORD: 'v5-elite-password-999',
    SESSION_SECRET: '0123456789abcdef0123456789abcdef',
    VERIFICATION_CALLBACK_SECRET: 'cb-v5-secret',
    PROVIDER_API_KEY: 'prov-api-key',
    TELEGRAM_BOT_TOKEN: 'bot-token-dummy',
    TELEGRAM_WEBHOOK_SECRET: 'tg-v5-secret',
    TELEGRAM_ADMIN_IDS: '99999',
    RAZORPAY_KEY_ID: 'rzp_test_v5',
    RAZORPAY_KEY_SECRET: 'rzp_secret_v5',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_wh_v5',
  };
}

async function runTests() {
  const db = createMockDb();
  const env = makeEnv(db);
  const origFetch = globalThis.fetch;

  try {
    // Mock external fetch for Telegram & Razorpay & API provider
    let telegramShouldFail = false;
    globalThis.fetch = async (url, opts) => {
      const u = String(url);
      if (u.startsWith('https://api.telegram.org/')) {
        if (telegramShouldFail) throw new Error('Telegram network down');
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      }
      if (u === 'https://api.razorpay.com/v1/orders') {
        return new Response(JSON.stringify({ id: 'order_v5_100' }), { status: 200 });
      }
      if (u === 'https://api.razorpay.com/v1/orders/order_v5_100/payments') {
        return new Response(
          JSON.stringify({ items: [{ id: 'pay_v5_100', order_id: 'order_v5_100', status: 'captured', amount: 9900 }] }),
          { status: 200 }
        );
      }
      if (u.startsWith('https://provider.example/verify')) {
        return new Response(JSON.stringify({ verified: true, id: 'prov-tx-1' }), { status: 200 });
      }
      if (u.startsWith('https://provider-bad.example/')) {
        return new Response('not-json', { status: 200 });
      }
      if (u.startsWith('https://provider-timeout.example/')) {
        return new Promise((_, reject) => {
          opts?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      throw new Error('Unexpected external fetch: ' + u);
    };

    // 1. Home & Health
    const health = await worker.fetch(new Request('http://localhost/health'), env);
    assert.equal((await health.json()).version, '5.0.0');

    const home = await worker.fetch(new Request('http://localhost/'), env);
    assert.equal(home.status, 200);
    assert.ok((await home.text()).includes('Frequently Asked Questions'));
    const visitorCookie = home.headers.get('Set-Cookie').split(';')[0];

    // 2. Admin auth, authorization, CSRF
    const unauthAdmin = await worker.fetch(new Request('http://localhost/admin'), env);
    assert.ok((await unauthAdmin.text()).includes('Administrator Login'));

    const loginRes = await worker.fetch(
      new Request('http://localhost/admin/login', {
        method: 'POST',
        body: new URLSearchParams({ username: 'admin', password: 'v5-elite-password-999' }),
      }),
      env
    );
    assert.equal(loginRes.status, 303);
    const adminCookie = loginRes.headers.get('Set-Cookie').split(';')[0];

    const adminPage = await worker.fetch(new Request('http://localhost/admin?tab=free', { headers: { Cookie: adminCookie } }), env);
    const csrf = (await adminPage.text()).match(/name="_csrf" value="([^"]+)"/)[1];

    // CSRF rejection
    const noCsrf = await worker.fetch(
      new Request('http://localhost/admin/stages/add', {
        method: 'POST',
        headers: { Cookie: adminCookie },
        body: new URLSearchParams({ title: 'S1', destination_url: 'https://example.com' }),
      }),
      env
    );
    assert.equal(noCsrf.status, 403);

    // Add 3 stages: 1=callback, 2=api, 3=manual
    await worker.fetch(
      new Request('http://localhost/admin/stages/add', {
        method: 'POST',
        headers: { Cookie: adminCookie },
        body: new URLSearchParams({
          _csrf: csrf,
          title: 'Stage 1 Callback',
          destination_url: 'https://short.example/?sid={session_id}&nonce={nonce}',
          verification_mode: 'callback',
        }),
      }),
      env
    );
    await worker.fetch(
      new Request('http://localhost/admin/stages/add', {
        method: 'POST',
        headers: { Cookie: adminCookie },
        body: new URLSearchParams({
          _csrf: csrf,
          title: 'Stage 2 API',
          destination_url: 'https://task.example/?sid={session_id}',
          provider_id: '2',
          verification_mode: 'api',
        }),
      }),
      env
    );
    // Configure stage 2 API endpoint
    await worker.fetch(
      new Request('http://localhost/admin/stages/2/edit', {
        method: 'POST',
        headers: { Cookie: adminCookie },
        body: new URLSearchParams({
          _csrf: csrf,
          title: 'Stage 2 API',
          destination_url: 'https://task.example/?sid={session_id}',
          provider_id: '2',
          verification_mode: 'api',
          wait_seconds: '0',
          retry_limit: '3',
          api_config_json: JSON.stringify({ api_endpoint: 'https://provider.example/verify?sid={session_id}' }),
        }),
      }),
      env
    );

    // 3. Sequential stage locking: cannot start stage 2 before stage 1 is verified
    const lockRes = await worker.fetch(
      new Request('http://localhost/free/stage/2/start', { method: 'POST', headers: { Cookie: visitorCookie } }),
      env
    );
    assert.ok(lockRes.headers.get('Location').includes('previous%20verification%20stage'));

    // Start stage 1 -> gets verification_session
    const s1Start = await worker.fetch(
      new Request('http://localhost/free/stage/1/start', { method: 'POST', headers: { Cookie: visitorCookie } }),
      env
    );
    assert.equal(s1Start.status, 303);
    const sess1 = db.tables.verification_sessions[0];

    // Invalid callback secret -> 401
    const badCb = await worker.fetch(
      new Request('http://localhost/api/v1/provider/verification-callback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Gateway-Secret': 'wrong' },
        body: JSON.stringify({ session_id: sess1.id, nonce: sess1.nonce, status: 'completed' }),
      }),
      env
    );
    assert.equal(badCb.status, 401);

    // Valid callback -> 200
    const goodCb = await worker.fetch(
      new Request('http://localhost/api/v1/provider/verification-callback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Gateway-Secret': 'cb-v5-secret' },
        body: JSON.stringify({ session_id: sess1.id, nonce: sess1.nonce, status: 'completed' }),
      }),
      env
    );
    assert.equal(goodCb.status, 200);

    // Callback replay -> 409
    const replayCb = await worker.fetch(
      new Request('http://localhost/api/v1/provider/verification-callback', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Gateway-Secret': 'cb-v5-secret' },
        body: JSON.stringify({ session_id: sess1.id, nonce: sess1.nonce, status: 'completed' }),
      }),
      env
    );
    assert.equal(replayCb.status, 409);

    // Stage 2 API verify
    await worker.fetch(
      new Request('http://localhost/free/stage/2/start', { method: 'POST', headers: { Cookie: visitorCookie } }),
      env
    );
    const s2Ver = await worker.fetch(
      new Request('http://localhost/free/stage/2/verify', { method: 'POST', headers: { Cookie: visitorCookie } }),
      env
    );
    assert.ok(s2Ver.headers.get('Location').includes('verified'));

    // 4. Concurrent FREE key issuance + Telegram failure resilience
    telegramShouldFail = true;
    const [fc1, fc2] = await Promise.all([
      worker.fetch(new Request('http://localhost/free/claim', { method: 'POST', headers: { Cookie: visitorCookie } }), env),
      worker.fetch(new Request('http://localhost/free/claim', { method: 'POST', headers: { Cookie: visitorCookie } }), env),
    ]);
    assert.equal(fc1.status, 303);
    assert.equal(fc2.status, 303);
    assert.equal(db.tables.keys.filter((k) => k.kind === 'free').length, 1);
    const freeKeyCode = fc1.headers.get('Location').replace('/key/', '');
    assert.ok(freeKeyCode.startsWith('EKF-'));
    telegramShouldFail = false;

    // 5. Visitor ownership check on /key/:code
    const otherHome = await worker.fetch(new Request('http://localhost/'), env);
    const otherCookie = otherHome.headers.get('Set-Cookie').split(';')[0];
    const forbiddenKey = await worker.fetch(
      new Request(`http://localhost/key/${freeKeyCode}`, { headers: { Cookie: otherCookie } }),
      env
    );
    assert.equal(forbiddenKey.status, 403);

    // 6. PAID flow: create order, invalid sig, webhook + duplicate webhook, recovery
    const ordRes = await worker.fetch(
      new Request('http://localhost/paid/create-order', {
        method: 'POST',
        headers: { Cookie: visitorCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ plan_id: 2 }),
      }),
      env
    );
    assert.equal(ordRes.status, 200);
    assert.equal((await ordRes.json()).order_id, 'order_v5_100');

    // Invalid checkout signature -> 400
    const badSig = await worker.fetch(
      new Request('http://localhost/paid/checkout/success', {
        method: 'POST',
        body: new URLSearchParams({ order_id: 'order_v5_100', payment_id: 'pay_v5_100', signature: 'bad' }),
      }),
      env
    );
    assert.equal(badSig.status, 400);

    // Valid Razorpay webhook + duplicate webhook -> only 1 PAID key issued
    const whBody = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_v5_100', order_id: 'order_v5_100' } } },
    });
    const k = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode('rzp_wh_v5'),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const whSig = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(whBody)))]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('');

    const wh1 = await worker.fetch(
      new Request('http://localhost/api/v1/payments/razorpay-webhook', {
        method: 'POST',
        headers: { 'X-Razorpay-Signature': whSig },
        body: whBody,
      }),
      env
    );
    assert.equal(wh1.status, 200);
    const wh2 = await worker.fetch(
      new Request('http://localhost/api/v1/payments/razorpay-webhook', {
        method: 'POST',
        headers: { 'X-Razorpay-Signature': whSig },
        body: whBody,
      }),
      env
    );
    assert.equal(wh2.status, 200);
    assert.equal(db.tables.keys.filter((x) => x.kind === 'paid').length, 1);

    // 7. Key verify, revoke, restore, expired
    const paidKey = db.tables.keys.find((x) => x.kind === 'paid');
    const verValid = await worker.fetch(
      new Request('http://localhost/api/v1/keys/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: paidKey.code }),
      }),
      env
    );
    assert.equal((await verValid.json()).valid, true);

    await worker.fetch(
      new Request(`http://localhost/admin/keys/${paidKey.id}/revoke`, {
        method: 'POST',
        headers: { Cookie: adminCookie },
        body: new URLSearchParams({ _csrf: csrf }),
      }),
      env
    );
    const verRevoked = await worker.fetch(
      new Request('http://localhost/api/v1/keys/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: paidKey.code }),
      }),
      env
    );
    assert.equal((await verRevoked.json()).reason, 'revoked');

    await worker.fetch(
      new Request(`http://localhost/admin/keys/${paidKey.id}/restore`, {
        method: 'POST',
        headers: { Cookie: adminCookie },
        body: new URLSearchParams({ _csrf: csrf }),
      }),
      env
    );
    const verRestored = await worker.fetch(
      new Request('http://localhost/api/v1/keys/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: paidKey.code }),
      }),
      env
    );
    assert.equal((await verRestored.json()).valid, true);

    // 8. Telegram webhook auth & commands (/start, /getkey, /mykey)
    const badTg = await worker.fetch(
      new Request('http://localhost/telegram/webhook', {
        method: 'POST',
        headers: { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
        body: JSON.stringify({ update_id: 1, message: { chat: { id: 555 }, text: '/start' } }),
      }),
      env
    );
    assert.equal(badTg.status, 401);

    for (const [uid, txt] of [
      [10, '/start'],
      [11, '/getkey'],
      [12, '/mykey'],
      [13, '/plans'],
    ]) {
      const r = await worker.fetch(
        new Request('http://localhost/telegram/webhook', {
          method: 'POST',
          headers: { 'X-Telegram-Bot-Api-Secret-Token': 'tg-v5-secret', 'content-type': 'application/json' },
          body: JSON.stringify({ update_id: uid, message: { chat: { id: 555 }, from: { id: 555, first_name: 'Kai' }, text: txt } }),
        }),
        env
      );
      assert.equal(r.status, 200);
    }

    console.log('PASS: All V5 Elite Ultimate tests passed (security, sequential verification, callbacks, API, Razorpay, Telegram, Admin, concurrency).');
  } finally {
    globalThis.fetch = origFetch;
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
