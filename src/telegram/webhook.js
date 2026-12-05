import { getAdminTelegramIds, getPublicBaseUrl } from '../config.js';
import { getSetting, rateLimit } from '../db.js';
import { b64u, now, sha256hex } from '../security.js';
import { logAudit } from '../services/audit-service.js';
import { getGatewayStats, issueKey, resetKeyDevice, revokeKey } from '../services/key-service.js';
import { completeVerifiedPayment, updatePaymentStatusAdmin } from '../services/payment-service.js';
import { getVisitorStageProgress } from '../services/verification-service.js';
import { answerCallback, telegramSend } from './bot.js';

export async function handleTelegramWebhook(req, env) {
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: true, ignored: true };
  let update;
  try {
    update = await req.json();
  } catch {
    return { error: 'bad update', status: 400 };
  }

  // Deduplicate Telegram update_id
  if (update.update_id) {
    const dup = await env.DB.prepare('SELECT update_id FROM telegram_updates WHERE update_id=?')
      .bind(Number(update.update_id))
      .first();
    if (dup) return { ok: true, deduplicated: true };
    const chatIdTmp = String(update.message?.chat?.id || update.callback_query?.message?.chat?.id || '');
    const cmdTmp = String(update.message?.text || update.callback_query?.data || '').slice(0, 60);
    await env.DB.prepare('INSERT OR IGNORE INTO telegram_updates(update_id,chat_id,command,processed_at) VALUES(?,?,?,?)')
      .bind(Number(update.update_id), chatIdTmp, cmdTmp, now())
      .run();
  }

  const admins = getAdminTelegramIds(env);

  if (update.callback_query) {
    const cq = update.callback_query;
    const fromId = String(cq.from?.id || '');
    const chatId = String(cq.message?.chat?.id || '');
    if (!admins.includes(fromId)) {
      await answerCallback(env, cq.id, 'Unauthorized');
      return { ok: true };
    }
    const data = String(cq.data || '');
    let m;
    if ((m = data.match(/^approve_pay:(\d+)$/))) {
      const r = await completeVerifiedPayment(env, {
        paymentId: Number(m[1]),
        eventType: 'telegram.admin_approved',
        providerEventId: `tg_approve:${m[1]}`,
        note: `Approved by Telegram admin ${fromId}`,
      });
      await answerCallback(env, cq.id, r.ok ? `Approved: ${r.keyCode}` : r.reason);
      if (chatId) await telegramSend(env, chatId, r.ok ? `✅ Payment #${m[1]} approved. Issued: ${r.keyCode}` : r.reason);
      return { ok: true };
    }
    if ((m = data.match(/^reject_pay:(\d+)$/))) {
      const r = await updatePaymentStatusAdmin(env, {
        paymentId: Number(m[1]),
        newStatus: 'failed',
        note: `Declined by Telegram admin ${fromId}`,
        actorId: fromId,
      });
      await answerCallback(env, cq.id, r.ok ? 'Payment rejected' : r.reason);
      if (chatId) await telegramSend(env, chatId, r.ok ? `❌ Payment #${m[1]} marked failed.` : r.reason);
      return { ok: true };
    }
    await answerCallback(env, cq.id, 'Unknown action');
    return { ok: true };
  }

  const msg = update.message;
  if (!msg?.text || !msg.chat?.id) return { ok: true };

  const chatId = String(msg.chat.id);
  const userId = String(msg.from?.id || '');
  const username = msg.from?.username || '';
  const firstName = msg.from?.first_name || 'there';
  const ts = now();

  if (userId) {
    await env.DB.prepare(
      'INSERT INTO telegram_users(telegram_user_id,chat_id,username,first_name,created_at,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(telegram_user_id) DO UPDATE SET chat_id=excluded.chat_id, username=excluded.username, first_name=excluded.first_name, updated_at=excluded.updated_at'
    )
      .bind(userId, chatId, String(username).slice(0, 80), String(firstName).slice(0, 80), ts, ts)
      .run();
  }

  const text = msg.text.trim();
  const parts = text.split(/\s+/);
  const cmd = parts[0].split('@')[0].toLowerCase();
  const isAdmin = admins.includes(userId);
  const send = (message, markup) => telegramSend(env, chatId, message, markup);

  if (cmd === '/start') {
    const appName = await getSetting(env, 'app_name', env.APP_NAME || 'Ethereal Key Gateway');
    await send(
      `👋 Welcome to ${appName}, ${firstName}!\n\nUse /getkey to open your personal Key Center, or /help to see all commands.`
    );
    return { ok: true };
  }

  if (cmd === '/help') {
    const help =
      '📖 COMMANDS\n\n/getkey — Open Key Center\n/mykey — View Your Keys\n/status — Verification & Key Status\n/plans — Available Plans\n/resetkey [KEY] — Reset Bound Device\n/support — Support Links\n/help — Show Commands';
    const adminHelp =
      '\n\nADMIN COMMANDS\n/stats — Gateway Stats\n/payments — Pending Payments\n/approvepay ID — Approve Payment\n/rejectpay ID [reason] — Reject Payment\n/genkey free|paid DAYS HOURS MINUTES [note]\n/keyinfo KEY — Inspect Key\n/resethwid KEY — Force Reset Device\n/revoke KEY — Revoke Key';
    await send(isAdmin ? help + adminHelp : help);
    return { ok: true };
  }

  if (cmd === '/plans') {
    const plans = (
      await env.DB.prepare('SELECT name,kind,price_paise,currency,duration_minutes FROM plans WHERE active=1 ORDER BY sort_order,id').all()
    ).results || [];
    const lines = plans.map((p) => {
      const price = p.kind === 'free' ? 'FREE' : `₹${(p.price_paise / 100).toFixed(2)}`;
      const dur = p.duration_minutes === 0 ? 'Lifetime' : `${Math.round(p.duration_minutes / 60)}h`;
      return `• ${p.name} (${p.kind.toUpperCase()}) — ${price} · ${dur}`;
    });
    await send(lines.length ? `📋 AVAILABLE PLANS\n\n${lines.join('\n')}\n\nUse /getkey to open the gateway.` : 'No active plans configured.');
    return { ok: true };
  }

  if (cmd === '/support') {
    const supportUrl = await getSetting(env, 'support_url', '');
    const tgUrl = await getSetting(env, 'telegram_url', '');
    const lines = ['🛟 SUPPORT'];
    if (supportUrl) lines.push(`Support: ${supportUrl}`);
    if (tgUrl) lines.push(`Telegram: ${tgUrl}`);
    if (lines.length === 1) lines.push('Contact the gateway administrator for assistance.');
    await send(lines.join('\n'));
    return { ok: true };
  }

  if (cmd === '/getkey') {
    if (!(await rateLimit(env, `tg_getkey:${chatId}`, 4, 60))) {
      await send('⏳ Please wait a minute before requesting another Key Center link.');
      return { ok: true };
    }

    const existing = await env.DB.prepare(
      'SELECT t.visitor_id FROM telegram_sessions t JOIN visitors v ON v.id=t.visitor_id WHERE t.chat_id=? ORDER BY t.linked_at DESC LIMIT 1'
    )
      .bind(chatId)
      .first();

    const visitorId = existing?.visitor_id || crypto.randomUUID();
    if (!existing) {
      await env.DB.prepare('INSERT OR IGNORE INTO visitors(id,created_at,last_seen_at) VALUES(?,?,?)')
        .bind(visitorId, ts, ts)
        .run();
      await env.DB.prepare(
        'INSERT INTO telegram_sessions(visitor_id,chat_id,telegram_user_id,linked_at,updated_at) VALUES(?,?,?,?,?)'
      )
        .bind(visitorId, chatId, userId, ts, ts)
        .run();
    } else {
      await env.DB.prepare('UPDATE telegram_sessions SET telegram_user_id=?, updated_at=? WHERE visitor_id=?')
        .bind(userId, ts, visitorId)
        .run();
    }

    await env.DB.prepare('UPDATE telegram_link_tokens SET used_at=? WHERE chat_id=? AND used_at IS NULL')
      .bind(ts, chatId)
      .run();

    const token = b64u(crypto.getRandomValues(new Uint8Array(24)));
    const hash = await sha256hex(token);
    await env.DB.prepare(
      'INSERT INTO telegram_link_tokens(token_hash,visitor_id,chat_id,expires_at) VALUES(?,?,?,?)'
    )
      .bind(hash, visitorId, chatId, new Date(Date.now() + 15 * 60 * 1000).toISOString())
      .run();

    const base = getPublicBaseUrl(req, env);
    const freeLink = `${base}/free?link=${encodeURIComponent(token)}`;
    const paidLink = `${base}/paid?link=${encodeURIComponent(token)}`;
    await send(
      '🔑 ETHEREAL KEY CENTER\n\nChoose FREE verification or PAID plans below. This link expires in 15 minutes.',
      {
        inline_keyboard: [
          [{ text: 'FREE KEY STAGES', url: freeLink }],
          [{ text: 'PAID PLANS', url: paidLink }],
        ],
      }
    );
    return { ok: true };
  }

  if (cmd === '/status') {
    const sess = await env.DB.prepare('SELECT visitor_id FROM telegram_sessions WHERE chat_id=? ORDER BY linked_at DESC LIMIT 1')
      .bind(chatId)
      .first();
    if (!sess) {
      await send('Your account is not linked yet. Use /getkey to open your Key Center first.');
      return { ok: true };
    }
    const [freeK, paidK, pendingRow, progress] = await Promise.all([
      env.DB.prepare(
        "SELECT COUNT(*) n FROM keys WHERE visitor_id=? AND kind='free' AND status='active' AND (expires_at IS NULL OR expires_at>?)"
      )
        .bind(sess.visitor_id, ts)
        .first(),
      env.DB.prepare(
        "SELECT COUNT(*) n FROM keys WHERE visitor_id=? AND kind='paid' AND status='active' AND (expires_at IS NULL OR expires_at>?)"
      )
        .bind(sess.visitor_id, ts)
        .first(),
      env.DB.prepare(
        "SELECT reference,order_ref FROM payments WHERE visitor_id=? AND status='pending' ORDER BY id DESC LIMIT 1"
      )
        .bind(sess.visitor_id)
        .first(),
      getVisitorStageProgress(env, sess.visitor_id),
    ]);
    const pendingText = pendingRow ? `1 (${pendingRow.reference})` : '0';
    await send(
      `📊 ACCOUNT STATUS\n\nActive FREE keys: ${freeK?.n || 0}\nActive PAID keys: ${paidK?.n || 0}\nFREE Verification: ${progress.verifiedCount}/${progress.totalCount} stages\nPending payments: ${pendingText}`
    );
    return { ok: true };
  }

  if (cmd === '/mykey') {
    const sess = await env.DB.prepare('SELECT visitor_id FROM telegram_sessions WHERE chat_id=? ORDER BY linked_at DESC LIMIT 1')
      .bind(chatId)
      .first();
    if (!sess) {
      await send('No linked key account found. Use /getkey to get started.');
      return { ok: true };
    }
    const rows =
      (
        await env.DB.prepare(
          'SELECT code,kind,status,expires_at,device_id FROM keys WHERE visitor_id=? ORDER BY id DESC LIMIT 10'
        )
          .bind(sess.visitor_id)
          .all()
      ).results || [];
    const out = rows
      .map((k) => {
        const expired = k.status === 'active' && k.expires_at && Date.parse(k.expires_at) <= Date.now();
        const st = expired ? 'EXPIRED' : k.status.toUpperCase();
        const dev = k.device_id ? 'Bound' : 'Unbound';
        return `🔑 ${k.code}\n${k.kind.toUpperCase()} · ${st} · ${k.expires_at ? k.expires_at.slice(0, 10) : 'Lifetime'} · Device: ${dev}`;
      })
      .join('\n\n');
    await send(rows.length ? `YOUR KEYS\n\n${out}` : 'You do not have any keys yet. Use /getkey to get started.');
    return { ok: true };
  }

  if (cmd === '/resetkey') {
    const sess = await env.DB.prepare('SELECT visitor_id FROM telegram_sessions WHERE chat_id=? ORDER BY linked_at DESC LIMIT 1')
      .bind(chatId)
      .first();
    if (!sess) {
      await send('No linked key account found. Use /getkey first.');
      return { ok: true };
    }
    let targetCode = parts[1];
    if (!targetCode) {
      const latest = await env.DB.prepare(
        "SELECT code FROM keys WHERE visitor_id=? AND status='active' AND device_id IS NOT NULL ORDER BY id DESC LIMIT 1"
      )
        .bind(sess.visitor_id)
        .first();
      targetCode = latest?.code;
    }
    if (!targetCode) {
      await send('No active device-bound key found. Usage: /resetkey EKF-XXXX-...');
      return { ok: true };
    }
    const maxResets = Number(await getSetting(env, 'max_device_resets', '2'));
    const res = await resetKeyDevice(env, targetCode, { visitorId: sess.visitor_id, isAdmin: false, maxResets });
    await send(
      res.ok
        ? `🔄 Device binding cleared for ${res.code}.\nResets used: ${res.resets_used}/${maxResets}`
        : `⚠️ ${res.reason}`
    );
    return { ok: true };
  }

  if (!isAdmin) {
    await send('Unknown command. Type /help to see available commands.');
    return { ok: true };
  }

  let out = 'Unknown admin command. Type /help';
  if (cmd === '/stats') {
    const st = await getGatewayStats(env);
    out = `📊 ADMIN STATS\n\nKeys: ${st.activeKeys} active / ${st.totalKeys} total (Free: ${st.freeKeys}, Paid: ${st.paidKeys})\nExpired: ${st.expiredKeys} · Revoked: ${st.revokedKeys}\nPayments: ${st.paidPayments} paid / ${st.pendingPayments} pending\nStages: ${st.activeStages} · Visitors: ${st.visitors}`;
  } else if (cmd === '/payments') {
    const r =
      (await env.DB.prepare("SELECT id,amount_paise,reference FROM payments WHERE status='pending' ORDER BY id DESC LIMIT 15").all())
        .results || [];
    out = r.map((p) => `#${p.id} · ₹${(p.amount_paise / 100).toFixed(2)} · ${p.reference}`).join('\n') || 'No pending payments.';
  } else if (cmd === '/approvepay') {
    const id = Number(parts[1]);
    if (!Number.isFinite(id) || id <= 0) out = 'Usage: /approvepay ID';
    else {
      const r = await completeVerifiedPayment(env, {
        paymentId: id,
        eventType: 'telegram.admin_approved',
        providerEventId: `tg_cmd_approve:${id}`,
        note: `Approved by Telegram admin ${userId}`,
      });
      out = r.ok ? `✅ Approved #${id}. Key: ${r.keyCode}` : r.reason;
    }
  } else if (cmd === '/rejectpay') {
    const id = Number(parts[1]);
    const reason = parts.slice(2).join(' ') || 'Invalid payment reference';
    if (!Number.isFinite(id) || id <= 0) out = 'Usage: /rejectpay ID [reason]';
    else {
      const r = await updatePaymentStatusAdmin(env, { paymentId: id, newStatus: 'failed', note: reason, actorId: userId });
      out = r.ok ? `❌ Marked payment #${id} as failed.` : r.reason;
    }
  } else if (cmd === '/genkey') {
    const kind = (parts[1] || '').toLowerCase();
    const d = Number(parts[2] || 0);
    const h = Number(parts[3] || 0);
    const m = Number(parts[4] || 0);
    const note = parts.slice(5).join(' ') || 'Telegram admin generated';
    if (!['free', 'paid'].includes(kind) || [d, h, m].some((x) => !Number.isFinite(x) || x < 0)) {
      out = 'Usage: /genkey free|paid DAYS HOURS MINUTES [note]';
    } else {
      const k = await issueKey(env, {
        kind,
        visitorId: 'telegram-admin',
        durationMinutes: d * 1440 + h * 60 + m,
        source: 'telegram_admin',
        note,
      });
      out = `✅ Generated ${k.kind.toUpperCase()} key:\n🔑 ${k.code}\nExpires: ${k.expires_at || 'Lifetime'}`;
    }
  } else if (cmd === '/revoke') {
    const code = (parts[1] || '').trim().toUpperCase();
    if (!code) out = 'Usage: /revoke KEY';
    else {
      const ok = await revokeKey(env, code, { reason: 'Revoked via Telegram admin', actorId: userId });
      out = ok ? `✅ Key ${code} revoked.` : 'Key not found or already inactive.';
    }
  } else if (cmd === '/keyinfo') {
    const code = (parts[1] || '').trim().toUpperCase();
    if (!code) out = 'Usage: /keyinfo KEY';
    else {
      const k = await env.DB.prepare('SELECT * FROM keys WHERE code=?').bind(code).first();
      out = k
        ? `🔑 ${k.code}\nType: ${k.kind.toUpperCase()}\nStatus: ${k.status.toUpperCase()}\nExpires: ${k.expires_at || 'Lifetime'}\nDevice: ${k.device_id || 'Unbound'}\nResets: ${k.device_resets || 0}\nSource: ${k.source}`
        : 'Key not found.';
    }
  } else if (cmd === '/resethwid') {
    const code = (parts[1] || '').trim().toUpperCase();
    if (!code) out = 'Usage: /resethwid KEY';
    else {
      const r = await resetKeyDevice(env, code, { isAdmin: true });
      out = r.ok ? `🔄 Admin reset device binding for ${r.code}.` : r.reason;
    }
  }

  await logAudit(env, {
    actorType: isAdmin ? 'telegram_admin' : 'telegram_user',
    actorId: userId || chatId,
    action: `telegram.${cmd.replace('/', '')}`,
    details: { chatId },
  });

  await send(out);
  return { ok: true };
}
