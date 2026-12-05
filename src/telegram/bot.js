export async function telegramSend(env, chatId, text, replyMarkup) {
  if (!env.TELEGRAM_BOT_TOKEN || !chatId) return false;
  const body = { chat_id: chatId, text, disable_web_page_preview: true };
  if (replyMarkup) body.reply_markup = replyMarkup;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function answerCallback(env, callbackQueryId, text = '') {
  if (!env.TELEGRAM_BOT_TOKEN || !callbackQueryId) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
    });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function getTelegramBotStatus(env) {
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: false, configured: false, message: 'TELEGRAM_BOT_TOKEN is not set.' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const [meRes, whRes] = await Promise.all([
      fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`, { signal: ctrl.signal }),
      fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getWebhookInfo`, { signal: ctrl.signal }),
    ]);
    const me = await meRes.json();
    const wh = await whRes.json();
    if (!me.ok) return { ok: false, configured: true, message: me.description || 'Invalid bot token' };
    return {
      ok: true,
      configured: true,
      username: me.result?.username || '',
      webhookUrl: wh.result?.url || '',
      pendingUpdates: wh.result?.pending_update_count || 0,
      lastError: wh.result?.last_error_message || '',
    };
  } catch {
    return { ok: false, configured: true, message: 'Failed to connect to Telegram Bot API.' };
  } finally {
    clearTimeout(timer);
  }
}
