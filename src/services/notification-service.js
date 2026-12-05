import { getAdminTelegramIds } from '../config.js';
import { getSetting } from '../db.js';
import { now } from '../security.js';
import { telegramSend } from '../telegram/bot.js';

export async function sendTelegramNotification(env, { chatId, visitorId, dedupeKey = null, text, replyMarkup }) {
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: false, skipped: true };

  let targetChatId = chatId;
  if (!targetChatId && visitorId) {
    const row = await env.DB.prepare(
      'SELECT chat_id FROM telegram_sessions WHERE visitor_id=? ORDER BY linked_at DESC LIMIT 1'
    )
      .bind(visitorId)
      .first();
    targetChatId = row?.chat_id || null;
  }
  if (!targetChatId) return { ok: false, skipped: true };

  if (dedupeKey) {
    const existing = await env.DB.prepare('SELECT id FROM notifications WHERE dedupe_key=?').bind(dedupeKey).first();
    if (existing) return { ok: true, deduplicated: true };
  }

  let status = 'sent';
  let error = '';
  try {
    const ok = await telegramSend(env, targetChatId, text, replyMarkup);
    if (!ok) {
      status = 'failed';
      error = 'Telegram API returned non-OK response';
    }
  } catch (e) {
    status = 'failed';
    error = String(e?.message || 'Telegram API error').slice(0, 200);
  }

  try {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO notifications(channel,target,dedupe_key,message,status,error,created_at) VALUES(?,?,?,?,?,?,?)'
    )
      .bind('telegram', String(targetChatId), dedupeKey, String(text).slice(0, 500), status, error, now())
      .run();
  } catch {
    // Never let notification logging throw
  }

  return { ok: status === 'sent', error };
}

export async function notifyAdminsTelegram(env, { dedupePrefix = null, text, replyMarkup }) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  const enabled = (await getSetting(env, 'telegram_notify_admin', '1')) === '1';
  if (!enabled) return;
  const admins = getAdminTelegramIds(env);
  await Promise.all(
    admins.map((adminChatId) =>
      sendTelegramNotification(env, {
        chatId: adminChatId,
        dedupeKey: dedupePrefix ? `${dedupePrefix}:${adminChatId}` : null,
        text,
        replyMarkup,
      })
    )
  );
}
