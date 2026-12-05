import { htmlEsc } from '../../security.js';

export function renderAdminTelegram({ csrf, settings, botStatus, publicBaseUrl }) {
  const hiddenCsrf = `<input type="hidden" name="_csrf" value="${htmlEsc(csrf)}">`;
  const webhookUrl = `${publicBaseUrl}/telegram/webhook`;

  return `
    <h2>Telegram Bot Status</h2>
    <div class="card" style="padding:16px;margin-bottom:20px">
      <p><b>Bot Token:</b> ${botStatus.configured ? '<span class="badge verified">CONFIGURED (SECRET)</span>' : '<span class="badge failed">NOT SET</span>'}</p>
      ${botStatus.username ? `<p><b>Bot Username:</b> @${htmlEsc(botStatus.username)}</p>` : ''}
      ${botStatus.webhookUrl ? `<p><b>Registered Webhook:</b> <code>${htmlEsc(botStatus.webhookUrl)}</code></p>` : ''}
      ${botStatus.lastError ? `<div class="notice error">Last Telegram webhook error: ${htmlEsc(botStatus.lastError)}</div>` : ''}
      ${botStatus.message && !botStatus.ok ? `<div class="notice">${htmlEsc(botStatus.message)}</div>` : ''}
      <form method="post" action="/admin/telegram/test">${hiddenCsrf}<button class="btn btn-secondary btn-sm">TEST BOT CONNECTION</button></form>
    </div>

    <h2>Notification Settings</h2>
    <form method="post" action="/admin/telegram-settings" style="margin-bottom:24px">
      ${hiddenCsrf}
      <label class="checkrow"><input type="checkbox" name="telegram_notify_admin" value="1" ${(settings.telegram_notify_admin ?? '1') === '1' ? 'checked' : ''}> Notify Telegram admins on new manual UPI submissions</label>
      <label class="checkrow"><input type="checkbox" name="telegram_notify_expiry" value="1" ${(settings.telegram_notify_expiry ?? '1') === '1' ? 'checked' : ''}> Include key expiry details in Telegram key delivery</label>
      <button class="btn btn-primary btn-sm">SAVE TELEGRAM SETTINGS</button>
    </form>

    <h2>Webhook Setup Command</h2>
    <p class="muted">Run once in browser or curl after deploying (replace placeholders with your secret values):</p>
    <div class="console">https://api.telegram.org/bot&lt;TELEGRAM_BOT_TOKEN&gt;/setWebhook?url=${htmlEsc(webhookUrl)}&amp;secret_token=&lt;TELEGRAM_WEBHOOK_SECRET&gt;</div>
  `;
}
