import { htmlEsc } from '../../security.js';

export function renderAdminFree({ csrf, settings, stages, providers }) {
  const hiddenCsrf = `<input type="hidden" name="_csrf" value="${htmlEsc(csrf)}">`;
  const freeMins = Number(settings.free_expiry_minutes ?? 1440);
  const d = Math.floor(freeMins / 1440);
  const h = Math.floor((freeMins % 1440) / 60);
  const m = freeMins % 60;

  const providerOpts = (selectedId) =>
    `<option value="">-- Custom / Direct --</option>` +
    providers
      .map((p) => `<option value="${p.id}" ${Number(selectedId) === p.id ? 'selected' : ''}>${htmlEsc(p.name)} (${htmlEsc(p.adapter_type)})</option>`)
      .join('');

  const modeOpts = (selected) =>
    [
      ['timed', 'Timed Confirmation'],
      ['callback', 'Signed Provider Callback'],
      ['api', 'Server-to-Server Status API'],
      ['manual', 'Admin Manual Verification'],
      ['redirect', 'Redirect Only (Strict)'],
    ]
      .map(([v, l]) => `<option value="${v}" ${selected === v ? 'selected' : ''}>${htmlEsc(l)}</option>`)
      .join('');

  const stageRows =
    stages
      .map(
        (s, idx) => `<div class="card" style="padding:16px;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div>
          <b>#${s.sort_order} · Stage ${idx + 1}: ${htmlEsc(s.title)}</b>
          <span class="badge ${s.active ? 'active' : 'revoked'}">${s.active ? 'ACTIVE' : 'DISABLED'}</span>
          <span class="badge ${s.last_health_status === 'healthy' ? 'verified' : s.last_health_status === 'error' ? 'failed' : 'pending'}">HEALTH: ${htmlEsc(s.last_health_status.toUpperCase())}</span>
        </div>
        <div class="admin-actions">
          <form method="post" action="/admin/stages/${s.id}/test">${hiddenCsrf}<button class="btn btn-secondary btn-sm">TEST PROVIDER</button></form>
          <form method="post" action="/admin/stages/${s.id}/toggle">${hiddenCsrf}<button class="btn btn-secondary btn-sm">${s.active ? 'DISABLE' : 'ENABLE'}</button></form>
          <form method="post" action="/admin/stages/${s.id}/move?dir=up">${hiddenCsrf}<button class="btn btn-secondary btn-sm">↑</button></form>
          <form method="post" action="/admin/stages/${s.id}/move?dir=down">${hiddenCsrf}<button class="btn btn-secondary btn-sm">↓</button></form>
          <form method="post" action="/admin/stages/${s.id}/delete" onsubmit="return confirm('Delete this stage?');">${hiddenCsrf}<button class="btn btn-danger btn-sm">DELETE</button></form>
        </div>
      </div>
      ${s.last_error ? `<div class="notice error" style="margin-bottom:10px">Last error: ${htmlEsc(s.last_error)}</div>` : ''}
      <form method="post" action="/admin/stages/${s.id}/edit">
        ${hiddenCsrf}
        <div class="inline-grid">
          <div><label>Title</label><input name="title" value="${htmlEsc(s.title)}" maxlength="80" required></div>
          <div><label>Destination URL</label><input name="destination_url" type="url" value="${htmlEsc(s.destination_url)}" required></div>
          <div><label>Provider</label><select name="provider_id">${providerOpts(s.provider_id)}</select></div>
          <div><label>Verification Mode</label><select name="verification_mode">${modeOpts(s.verification_mode)}</select></div>
          <div><label>Wait Seconds</label><input name="wait_seconds" type="number" min="0" max="600" value="${Number(s.wait_seconds || 0)}"></div>
          <div><label>Retry Limit</label><input name="retry_limit" type="number" min="1" max="20" value="${Number(s.retry_limit || 3)}"></div>
        </div>
        <label>Description</label>
        <input name="description" value="${htmlEsc(s.description)}" maxlength="200">
        <label>API Config JSON (optional: api_endpoint, http_method, auth_header, secret_env_key, response_path, success_value)</label>
        <input name="api_config_json" value="${htmlEsc(s.api_config_json || '{}')}">
        <button class="btn btn-primary btn-sm" style="margin-top:10px">SAVE STAGE</button>
      </form>
    </div>`
      )
      .join('') || '<p class="muted">No verification stages configured yet.</p>';

  return `
    <h2>FREE System Settings</h2>
    <form method="post" action="/admin/free-settings" style="margin-bottom:24px">
      ${hiddenCsrf}
      <label class="checkrow"><input type="checkbox" name="free_enabled" value="1" ${(settings.free_enabled ?? '1') === '1' ? 'checked' : ''}> Enable FREE Key System</label>
      <div class="inline-grid">
        <div><label>Cooldown (Minutes)</label><input name="free_cooldown_minutes" type="number" min="0" value="${htmlEsc(settings.free_cooldown_minutes ?? '0')}"></div>
        <div><label>Max Active FREE Keys / Visitor</label><input name="free_max_active" type="number" min="1" max="10" value="${htmlEsc(settings.free_max_active ?? '1')}"></div>
        <div><label>Session TTL (Minutes)</label><input name="verification_session_ttl_minutes" type="number" min="5" max="1440" value="${htmlEsc(settings.verification_session_ttl_minutes ?? '30')}"></div>
      </div>
      <label>FREE Key Duration (Days / Hours / Minutes — 0/0/0 = Lifetime)</label>
      <div class="triple"><input name="free_days" type="number" min="0" value="${d}"><input name="free_hours" type="number" min="0" value="${h}"><input name="free_minutes" type="number" min="0" value="${m}"></div>
      <button class="btn btn-primary btn-sm" style="margin-top:12px">SAVE FREE SETTINGS</button>
    </form>

    <h2>Add Verification Stage</h2>
    <form method="post" action="/admin/stages/add" style="margin-bottom:24px">
      ${hiddenCsrf}
      <div class="inline-grid">
        <div><label>Stage Title</label><input name="title" placeholder="e.g. Sponsor Link" maxlength="80" required></div>
        <div><label>Destination URL</label><input name="destination_url" type="url" placeholder="https://example.com/?sid={session_id}" required></div>
        <div><label>Provider</label><select name="provider_id">${providerOpts('')}</select></div>
        <div><label>Verification Mode</label><select name="verification_mode">${modeOpts('timed')}</select></div>
        <div><label>Wait Seconds</label><input name="wait_seconds" type="number" min="0" max="600" value="5"></div>
      </div>
      <label>Description (optional)</label>
      <input name="description" maxlength="200" placeholder="Instructions shown to the user">
      <button class="btn btn-accent btn-sm" style="margin-top:12px">ADD STAGE</button>
    </form>

    <h2>Configured Stages (${stages.length})</h2>
    ${stageRows}
  `;
}
