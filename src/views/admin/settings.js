import { htmlEsc } from '../../security.js';

export function renderAdminSettings({ csrf, settings }) {
  const hiddenCsrf = `<input type="hidden" name="_csrf" value="${htmlEsc(csrf)}">`;

  return `
    <h2>General &amp; Security Settings</h2>
    <form method="post" action="/admin/settings">
      ${hiddenCsrf}
      <div class="inline-grid">
        <div><label>Application Name</label><input name="app_name" value="${htmlEsc(settings.app_name || 'Ethereal Key Gateway')}" maxlength="80" required></div>
        <div><label>Website URL</label><input name="website_url" value="${htmlEsc(settings.website_url || '')}" placeholder="https://example.com"></div>
        <div><label>Support Link</label><input name="support_url" value="${htmlEsc(settings.support_url || '')}" placeholder="https://t.me/your_support"></div>
        <div><label>Telegram Bot/Channel Link</label><input name="telegram_url" value="${htmlEsc(settings.telegram_url || '')}" placeholder="https://t.me/your_bot"></div>
      </div>
      <label>Footer Text</label>
      <input name="footer_text" value="${htmlEsc(settings.footer_text || 'ETHEREAL // ACCESS GATEWAY V5')}" maxlength="120">
      <div class="inline-grid">
        <div><label>Max Self-Service Device Resets (/resetkey)</label><input name="max_device_resets" type="number" min="0" max="50" value="${htmlEsc(settings.max_device_resets ?? '2')}"></div>
      </div>
      <label class="checkrow"><input type="checkbox" name="hwid_lock_enabled" value="1" ${(settings.hwid_lock_enabled ?? '1') === '1' ? 'checked' : ''}> Enable HWID / Device binding when API sends device_id</label>
      <label class="checkrow"><input type="checkbox" name="maintenance_mode" value="1" ${(settings.maintenance_mode ?? '0') === '1' ? 'checked' : ''}> Enable Maintenance Mode banner on public site</label>
      <button class="btn btn-primary btn-sm" style="margin-top:12px">SAVE GENERAL SETTINGS</button>
    </form>
  `;
}
