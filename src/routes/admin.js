import { getPublicBaseUrl } from '../config.js';
import { getAllSettings, rateLimit, setSetting } from '../db.js';
import {
  authenticateAdmin,
  createAdminSession,
  getAdminSession,
  revokeAdminSession,
  revokeAllAdminSessions,
  verifyAdminCsrf,
} from '../middleware/auth.js';
import { now, redirectResponse, securityHeaders, setCookie } from '../security.js';
import { logAudit } from '../services/audit-service.js';
import { getGatewayStats, issueKey, resetKeyDevice, restoreKey, revokeKey } from '../services/key-service.js';
import { completeVerifiedPayment, updatePaymentStatusAdmin } from '../services/payment-service.js';
import { testStageProvider } from '../services/verification-service.js';
import { getTelegramBotStatus } from '../telegram/bot.js';
import { clampInt, isValidHttpUrl, readForm } from '../validation.js';
import { renderAdminAudit } from '../views/admin/audit.js';
import { renderAdminFree } from '../views/admin/free.js';
import { renderAdminKeys } from '../views/admin/keys.js';
import { renderAdminLogin, renderAdminShell } from '../views/admin/layout.js';
import { renderAdminOverview } from '../views/admin/overview.js';
import { renderAdminPaid } from '../views/admin/paid.js';
import { renderAdminSettings } from '../views/admin/settings.js';
import { renderAdminTelegram } from '../views/admin/telegram.js';

async function normalizeStageOrder(env) {
  const rows = (await env.DB.prepare('SELECT id FROM verification_stages ORDER BY sort_order ASC, id ASC').all()).results || [];
  if (!rows.length) return;
  await env.DB.batch(
    rows.map((r, i) => env.DB.prepare('UPDATE verification_stages SET sort_order=? WHERE id=?').bind(i + 1, r.id))
  );
}

export function registerAdminRoutes(router) {
  router.get('/admin', async (req, env) => {
    const sess = await getAdminSession(req, env);
    if (!sess) return renderAdminLogin({ env });

    const url = new URL(req.url);
    const tab = ['overview', 'free', 'paid', 'keys', 'telegram', 'settings', 'audit'].includes(url.searchParams.get('tab'))
      ? url.searchParams.get('tab')
      : 'overview';
    const settings = await getAllSettings(env);
    let bodyHtml = '';

    if (tab === 'overview') {
      const [stats, recentAudit] = await Promise.all([
        getGatewayStats(env),
        env.DB.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 15').all(),
      ]);
      bodyHtml = renderAdminOverview({
        stats,
        recentAudit: recentAudit.results || [],
        tgConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
      });
    } else if (tab === 'free') {
      const [stages, providers] = await Promise.all([
        env.DB.prepare('SELECT * FROM verification_stages ORDER BY sort_order ASC, id ASC').all(),
        env.DB.prepare('SELECT * FROM provider_configs WHERE active=1 ORDER BY id ASC').all(),
      ]);
      bodyHtml = renderAdminFree({
        csrf: sess.csrf_token,
        settings,
        stages: stages.results || [],
        providers: providers.results || [],
      });
    } else if (tab === 'paid') {
      const [plans, payments] = await Promise.all([
        env.DB.prepare('SELECT * FROM plans ORDER BY sort_order ASC, id ASC').all(),
        env.DB.prepare('SELECT * FROM payments ORDER BY id DESC LIMIT 50').all(),
      ]);
      bodyHtml = renderAdminPaid({
        csrf: sess.csrf_token,
        settings,
        plans: plans.results || [],
        payments: payments.results || [],
      });
    } else if (tab === 'keys') {
      const q = (url.searchParams.get('q') || '').trim();
      const kind = ['free', 'paid'].includes(url.searchParams.get('kind')) ? url.searchParams.get('kind') : 'all';
      const status = ['active', 'expired', 'revoked'].includes(url.searchParams.get('status'))
        ? url.searchParams.get('status')
        : 'all';

      let sql = 'SELECT * FROM keys WHERE 1=1';
      const binds = [];
      if (kind !== 'all') {
        sql += ' AND kind=?';
        binds.push(kind);
      }
      if (status === 'active') {
        sql += " AND status='active' AND (expires_at IS NULL OR expires_at>?)";
        binds.push(now());
      } else if (status === 'expired') {
        sql += " AND (status='expired' OR (status='active' AND expires_at IS NOT NULL AND expires_at<=?))";
        binds.push(now());
      } else if (status === 'revoked') {
        sql += " AND status='revoked'";
      }
      if (q) {
        sql += ' AND (code LIKE ? OR visitor_id LIKE ? OR note LIKE ?)';
        const like = `%${q}%`;
        binds.push(like, like, like);
      }
      sql += ' ORDER BY id DESC LIMIT 100';
      const keysRes = await env.DB.prepare(sql).bind(...binds).all();
      bodyHtml = renderAdminKeys({
        csrf: sess.csrf_token,
        keys: keysRes.results || [],
        filter: { q, kind, status },
      });
    } else if (tab === 'telegram') {
      const botStatus = url.searchParams.get('tested') === '1'
        ? await getTelegramBotStatus(env)
        : { configured: Boolean(env.TELEGRAM_BOT_TOKEN), ok: true };
      bodyHtml = renderAdminTelegram({
        csrf: sess.csrf_token,
        settings,
        botStatus,
        publicBaseUrl: getPublicBaseUrl(req, env),
      });
    } else if (tab === 'settings') {
      bodyHtml = renderAdminSettings({ csrf: sess.csrf_token, settings });
    } else if (tab === 'audit') {
      const logs = (await env.DB.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all()).results || [];
      bodyHtml = renderAdminAudit({ logs });
    }

    return renderAdminShell({
      env,
      settings,
      csrf: sess.csrf_token,
      tab,
      notice: url.searchParams.get('notice') || '',
      error: url.searchParams.get('error') || '',
      bodyHtml,
    });
  });

  router.post('/admin/login', async (req, env) => {
    if (!env.SESSION_SECRET || String(env.SESSION_SECRET).length < 32) {
      return new Response('Configure SESSION_SECRET (at least 32 characters) in Worker secrets first.', { status: 503 });
    }
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await rateLimit(env, `v5_login:${ip}`, 8, 300))) {
      return new Response('Too many login attempts. Try again in 5 minutes.', { status: 429 });
    }
    const f = await readForm(req);
    const admin = await authenticateAdmin(env, f.username, f.password);
    if (!admin) {
      await logAudit(env, {
        actorType: 'anonymous',
        actorId: String(f.username || '').slice(0, 60),
        action: 'admin.login_failed',
        ip,
      });
      return renderAdminLogin({ env, error: 'Invalid credentials' });
    }

    const session = await createAdminSession(req, env, admin.id);
    await logAudit(env, {
      actorType: 'admin',
      actorId: admin.username,
      action: 'admin.login_success',
      ip,
    });
    return redirectResponse('/admin', { 'Set-Cookie': session.cookieHeader });
  });

  router.get('/admin/keys/export', async (req, env) => {
    const sess = await getAdminSession(req, env);
    if (!sess) return new Response('Admin login required', { status: 401 });
    const rows = (await env.DB.prepare('SELECT code,kind,status,source,expires_at,created_at FROM keys ORDER BY id DESC LIMIT 500').all()).results || [];
    const csvCell = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
    const csv = ['code,kind,status,source,expires_at,created_at']
      .concat(rows.map((r) => [r.code, r.kind, r.status, r.source, r.expires_at || 'LIFETIME', r.created_at].map(csvCell).join(',')))
      .join('\n');
    return new Response(csv, {
      headers: securityHeaders({
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': 'attachment; filename="ethereal-v5-keys.csv"',
      }),
    });
  });

  // Protected Admin POST routes
  router.post(/^\/admin\/.+/, async (req, env) => {
    const sess = await getAdminSession(req, env);
    if (!sess) return new Response('Admin login required', { status: 401 });
    const f = await readForm(req);
    if (!(await verifyAdminCsrf(req, sess, f))) {
      return new Response('Invalid CSRF token', { status: 403 });
    }

    const url = new URL(req.url);
    const path = url.pathname;
    const ip = req.headers.get('CF-Connecting-IP') || '';
    let m;

    if (path === '/admin/logout') {
      await revokeAdminSession(env, sess.id);
      return redirectResponse('/', { 'Set-Cookie': setCookie('ekg_v5_admin', '', env, 0, 'Strict') });
    }
    if (path === '/admin/logout-all') {
      await revokeAllAdminSessions(env, sess.admin_id);
      return redirectResponse('/admin', { 'Set-Cookie': setCookie('ekg_v5_admin', '', env, 0, 'Strict') });
    }

    if (path === '/admin/free-settings') {
      const mins = Math.max(0, Number(f.free_days || 0) * 1440 + Number(f.free_hours || 0) * 60 + Number(f.free_minutes || 0));
      await Promise.all([
        setSetting(env, 'free_enabled', f.free_enabled === '1' ? '1' : '0'),
        setSetting(env, 'free_expiry_minutes', mins),
        setSetting(env, 'free_cooldown_minutes', clampInt(f.free_cooldown_minutes, 0, 10080, 0)),
        setSetting(env, 'free_max_active', clampInt(f.free_max_active, 1, 10, 1)),
        setSetting(env, 'verification_session_ttl_minutes', clampInt(f.verification_session_ttl_minutes, 5, 1440, 30)),
      ]);
      await logAudit(env, { actorType: 'admin', actorId: sess.username, action: 'settings.free_updated', ip });
      return redirectResponse('/admin?tab=free&notice=FREE+settings+saved');
    }

    if (path === '/admin/stages/add') {
      const title = String(f.title || '').trim();
      const dest = String(f.destination_url || '').trim();
      const mode = ['timed', 'callback', 'api', 'manual', 'redirect'].includes(f.verification_mode)
        ? f.verification_mode
        : 'timed';
      if (!title || title.length > 80 || !isValidHttpUrl(dest)) {
        return redirectResponse('/admin?tab=free&error=Invalid+stage+title+or+URL');
      }
      const pos = await env.DB.prepare('SELECT COALESCE(MAX(sort_order),0)+1 p FROM verification_stages').first();
      const ts = now();
      await env.DB.prepare(
        'INSERT INTO verification_stages(title,description,destination_url,provider_id,verification_mode,wait_seconds,sort_order,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)'
      )
        .bind(
          title,
          String(f.description || '').slice(0, 200),
          dest,
          f.provider_id ? Number(f.provider_id) : null,
          mode,
          clampInt(f.wait_seconds, 0, 600, 5),
          pos?.p || 1,
          ts,
          ts
        )
        .run();
      await logAudit(env, { actorType: 'admin', actorId: sess.username, action: 'stage.created', details: { title, mode }, ip });
      return redirectResponse('/admin?tab=free&notice=Stage+added');
    }

    if ((m = path.match(/^\/admin\/stages\/(\d+)\/edit$/))) {
      const title = String(f.title || '').trim();
      const dest = String(f.destination_url || '').trim();
      const mode = ['timed', 'callback', 'api', 'manual', 'redirect'].includes(f.verification_mode)
        ? f.verification_mode
        : 'timed';
      if (!title || title.length > 80 || !isValidHttpUrl(dest)) {
        return redirectResponse('/admin?tab=free&error=Invalid+stage+title+or+URL');
      }
      let apiJson = '{}';
      try {
        apiJson = JSON.stringify(JSON.parse(String(f.api_config_json || '{}')));
      } catch {
        return redirectResponse('/admin?tab=free&error=Invalid+API+Config+JSON');
      }
      await env.DB.prepare(
        'UPDATE verification_stages SET title=?,description=?,destination_url=?,provider_id=?,verification_mode=?,wait_seconds=?,retry_limit=?,api_config_json=?,updated_at=? WHERE id=?'
      )
        .bind(
          title,
          String(f.description || '').slice(0, 200),
          dest,
          f.provider_id ? Number(f.provider_id) : null,
          mode,
          clampInt(f.wait_seconds, 0, 600, 5),
          clampInt(f.retry_limit, 1, 20, 3),
          apiJson,
          now(),
          Number(m[1])
        )
        .run();
      await logAudit(env, { actorType: 'admin', actorId: sess.username, action: 'stage.updated', targetId: m[1], ip });
      return redirectResponse('/admin?tab=free&notice=Stage+updated');
    }

    if ((m = path.match(/^\/admin\/stages\/(\d+)\/test$/))) {
      const res = await testStageProvider(env, Number(m[1]));
      const q = res.ok ? `notice=${encodeURIComponent(res.message)}` : `error=${encodeURIComponent(res.message)}`;
      return redirectResponse(`/admin?tab=free&${q}`);
    }

    if ((m = path.match(/^\/admin\/stages\/(\d+)\/toggle$/))) {
      await env.DB.prepare('UPDATE verification_stages SET active=CASE WHEN active=1 THEN 0 ELSE 1 END, updated_at=? WHERE id=?')
        .bind(now(), Number(m[1]))
        .run();
      return redirectResponse('/admin?tab=free');
    }

    if ((m = path.match(/^\/admin\/stages\/(\d+)\/delete$/))) {
      await env.DB.prepare('DELETE FROM verification_stages WHERE id=?').bind(Number(m[1])).run();
      await normalizeStageOrder(env);
      await logAudit(env, { actorType: 'admin', actorId: sess.username, action: 'stage.deleted', targetId: m[1], ip });
      return redirectResponse('/admin?tab=free&notice=Stage+deleted');
    }

    if ((m = path.match(/^\/admin\/stages\/(\d+)\/move$/))) {
      await normalizeStageOrder(env);
      const id = Number(m[1]);
      const dir = url.searchParams.get('dir');
      const row = await env.DB.prepare('SELECT id,sort_order FROM verification_stages WHERE id=?').bind(id).first();
      if (row) {
        const other = await env.DB.prepare(
          dir === 'up'
            ? 'SELECT id,sort_order FROM verification_stages WHERE sort_order<? ORDER BY sort_order DESC LIMIT 1'
            : 'SELECT id,sort_order FROM verification_stages WHERE sort_order>? ORDER BY sort_order ASC LIMIT 1'
        )
          .bind(row.sort_order)
          .first();
        if (other) {
          await env.DB.batch([
            env.DB.prepare('UPDATE verification_stages SET sort_order=? WHERE id=?').bind(other.sort_order, id),
            env.DB.prepare('UPDATE verification_stages SET sort_order=? WHERE id=?').bind(row.sort_order, other.id),
          ]);
        }
      }
      return redirectResponse('/admin?tab=free');
    }

    if (path === '/admin/paid-settings') {
      const mode = ['manual', 'automatic', 'both'].includes(f.payment_mode) ? f.payment_mode : 'both';
      await Promise.all([
        setSetting(env, 'paid_enabled', f.paid_enabled === '1' ? '1' : '0'),
        setSetting(env, 'payment_mode', mode),
        setSetting(env, 'upi_id', String(f.upi_id || '').slice(0, 120)),
      ]);
      await logAudit(env, { actorType: 'admin', actorId: sess.username, action: 'settings.paid_updated', ip });
      return redirectResponse('/admin?tab=paid&notice=PAID+settings+saved');
    }

    if (path === '/admin/plans/add') {
      const name = String(f.name || '').trim().slice(0, 80);
      const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-4)}`;
      const pricePaise = Math.max(100, Math.round(Number(f.price_rupees || 0) * 100));
      const durationMin = Math.max(0, Number(f.duration_days || 0) * 1440);
      const benefits = String(f.benefits || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      const ts = now();
      await env.DB.prepare(
        "INSERT INTO plans(slug,name,kind,description,benefits_json,price_paise,currency,duration_minutes,max_devices,active,sort_order,created_at,updated_at) VALUES(?,?,'paid',?,?,?,'INR',?,?,1,10,?,?)"
      )
        .bind(
          slug,
          name,
          String(f.description || '').slice(0, 200),
          JSON.stringify(benefits),
          pricePaise,
          durationMin,
          clampInt(f.max_devices, 1, 10, 1),
          ts,
          ts
        )
        .run();
      await logAudit(env, { actorType: 'admin', actorId: sess.username, action: 'plan.created', details: { name }, ip });
      return redirectResponse('/admin?tab=paid&notice=Plan+created');
    }

    if ((m = path.match(/^\/admin\/plans\/(\d+)\/toggle$/))) {
      await env.DB.prepare('UPDATE plans SET active=CASE WHEN active=1 THEN 0 ELSE 1 END, updated_at=? WHERE id=?')
        .bind(now(), Number(m[1]))
        .run();
      return redirectResponse('/admin?tab=paid');
    }

    if ((m = path.match(/^\/admin\/plans\/(\d+)\/delete$/))) {
      await env.DB.prepare("DELETE FROM plans WHERE id=? AND kind='paid'").bind(Number(m[1])).run();
      return redirectResponse('/admin?tab=paid&notice=Plan+deleted');
    }

    if ((m = path.match(/^\/admin\/payments\/(\d+)\/approve$/))) {
      const res = await completeVerifiedPayment(env, {
        paymentId: Number(m[1]),
        eventType: 'admin.manual_approved',
        providerEventId: `admin_approve:${m[1]}`,
        note: `Approved by ${sess.username}`,
      });
      return redirectResponse(
        `/admin?tab=paid&${res.ok ? `notice=${encodeURIComponent(`Approved! Issued ${res.keyCode}`)}` : `error=${encodeURIComponent(res.reason)}`}`
      );
    }

    if ((m = path.match(/^\/admin\/payments\/(\d+)\/reject$/))) {
      const res = await updatePaymentStatusAdmin(env, {
        paymentId: Number(m[1]),
        newStatus: 'failed',
        note: `Rejected by ${sess.username}`,
        actorId: sess.username,
      });
      return redirectResponse(
        `/admin?tab=paid&${res.ok ? 'notice=Payment+marked+failed' : `error=${encodeURIComponent(res.reason)}`}`
      );
    }

    if (path === '/admin/keys/generate') {
      const kind = f.kind === 'free' ? 'free' : 'paid';
      const mins = Math.max(0, Number(f.days || 0) * 1440);
      const k = await issueKey(env, {
        kind,
        visitorId: 'admin',
        durationMinutes: mins,
        source: 'admin',
        note: String(f.note || 'Admin generated').slice(0, 120),
      });
      return redirectResponse(`/admin?tab=keys&notice=${encodeURIComponent(`Generated ${k.code}`)}`);
    }

    if ((m = path.match(/^\/admin\/keys\/(\d+)\/revoke$/))) {
      await revokeKey(env, Number(m[1]), { actorId: sess.username, ip });
      return redirectResponse('/admin?tab=keys&notice=Key+revoked');
    }

    if ((m = path.match(/^\/admin\/keys\/(\d+)\/restore$/))) {
      const r = await restoreKey(env, Number(m[1]), { actorId: sess.username, ip });
      return redirectResponse(
        `/admin?tab=keys&${r.ok ? 'notice=Key+restored' : `error=${encodeURIComponent(r.reason)}`}`
      );
    }

    if ((m = path.match(/^\/admin\/keys\/(\d+)\/resethwid$/))) {
      const k = await env.DB.prepare('SELECT code FROM keys WHERE id=?').bind(Number(m[1])).first();
      if (k) await resetKeyDevice(env, k.code, { isAdmin: true });
      return redirectResponse('/admin?tab=keys&notice=HWID+reset');
    }

    if (path === '/admin/telegram/test') {
      return redirectResponse('/admin?tab=telegram&tested=1');
    }

    if (path === '/admin/telegram-settings') {
      await Promise.all([
        setSetting(env, 'telegram_notify_admin', f.telegram_notify_admin === '1' ? '1' : '0'),
        setSetting(env, 'telegram_notify_expiry', f.telegram_notify_expiry === '1' ? '1' : '0'),
      ]);
      return redirectResponse('/admin?tab=telegram&notice=Telegram+settings+saved');
    }

    if (path === '/admin/settings') {
      await Promise.all([
        setSetting(env, 'app_name', String(f.app_name || 'Ethereal Key Gateway').slice(0, 80)),
        setSetting(env, 'website_url', String(f.website_url || '').slice(0, 200)),
        setSetting(env, 'support_url', String(f.support_url || '').slice(0, 200)),
        setSetting(env, 'telegram_url', String(f.telegram_url || '').slice(0, 200)),
        setSetting(env, 'footer_text', String(f.footer_text || 'ETHEREAL // ACCESS GATEWAY V5').slice(0, 120)),
        setSetting(env, 'max_device_resets', clampInt(f.max_device_resets, 0, 50, 2)),
        setSetting(env, 'hwid_lock_enabled', f.hwid_lock_enabled === '1' ? '1' : '0'),
        setSetting(env, 'maintenance_mode', f.maintenance_mode === '1' ? '1' : '0'),
      ]);
      await logAudit(env, { actorType: 'admin', actorId: sess.username, action: 'settings.general_updated', ip });
      return redirectResponse('/admin?tab=settings&notice=General+settings+saved');
    }

    return new Response('Not found', { status: 404 });
  });
}
