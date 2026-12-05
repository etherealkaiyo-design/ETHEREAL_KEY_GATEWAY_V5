import { constantTime, jsonResponse } from '../security.js';
import { handleTelegramWebhook } from '../telegram/webhook.js';

export function registerTelegramRoutes(router) {
  router.post('/telegram/webhook', async (req, env) => {
    if (env.TELEGRAM_BOT_TOKEN && !env.TELEGRAM_WEBHOOK_SECRET) {
      return jsonResponse({ error: 'Telegram webhook secret is not configured' }, 503);
    }
    if (
      env.TELEGRAM_BOT_TOKEN &&
      !(await constantTime(
        req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '',
        env.TELEGRAM_WEBHOOK_SECRET || ''
      ))
    ) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
    const res = await handleTelegramWebhook(req, env);
    return jsonResponse(res, res.status || 200);
  });
}
