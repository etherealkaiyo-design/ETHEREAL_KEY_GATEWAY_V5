import { htmlEsc } from '../../security.js';

export function renderAdminKeys({ csrf, keys, filter }) {
  const hiddenCsrf = `<input type="hidden" name="_csrf" value="${htmlEsc(csrf)}">`;

  const rows =
    keys
      .map((k) => {
        const isExpired = k.status === 'expired' || (k.status === 'active' && k.expires_at && Date.parse(k.expires_at) <= Date.now());
        const stBadge = isExpired ? 'failed' : k.status === 'active' ? 'active' : 'revoked';
        const stText = isExpired ? 'EXPIRED' : k.status.toUpperCase();
        return `<div class="admin-row">
        <span>
          <span class="badge ${k.kind}">${htmlEsc(k.kind.toUpperCase())}</span>
          <span class="badge ${stBadge}">${htmlEsc(stText)}</span>
          <b>${htmlEsc(k.code)}</b>
          <small>Source: ${htmlEsc(k.source)} · Expires: ${k.expires_at ? htmlEsc(k.expires_at.slice(0, 16).replace('T', ' ')) : 'Lifetime'} · Device: ${k.device_id ? htmlEsc(k.device_id.slice(0, 24)) : 'Unbound'} (Resets: ${k.device_resets || 0})${k.note ? ` · ${htmlEsc(k.note)}` : ''}</small>
        </span>
        <div class="admin-actions">
          ${k.device_id ? `<form method="post" action="/admin/keys/${k.id}/resethwid">${hiddenCsrf}<button class="btn btn-secondary btn-sm">RESET HWID</button></form>` : ''}
          ${k.status === 'active' && !isExpired ? `<form method="post" action="/admin/keys/${k.id}/revoke">${hiddenCsrf}<button class="btn btn-danger btn-sm">REVOKE</button></form>` : ''}
          ${k.status === 'revoked' && !isExpired ? `<form method="post" action="/admin/keys/${k.id}/restore">${hiddenCsrf}<button class="btn btn-accent btn-sm">RESTORE</button></form>` : ''}
        </div>
      </div>`;
      })
      .join('') || '<p class="muted">No keys match this filter.</p>';

  return `
    <h2>Generate Key</h2>
    <form method="post" action="/admin/keys/generate" style="margin-bottom:24px">
      ${hiddenCsrf}
      <div class="inline-grid">
        <div><label>Tier</label><select name="kind"><option value="paid">PAID (EKP-)</option><option value="free">FREE (EKF-)</option></select></div>
        <div><label>Days (0 for Lifetime)</label><input name="days" type="number" min="0" value="30"></div>
        <div><label>Note</label><input name="note" maxlength="120" placeholder="Optional note"></div>
        <div><button class="btn btn-accent btn-sm">GENERATE KEY</button></div>
      </div>
    </form>

    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px">
      <h2 style="margin:0">Key Management</h2>
      <a class="btn btn-secondary btn-sm" href="/admin/keys/export?kind=${encodeURIComponent(filter.kind)}&status=${encodeURIComponent(filter.status)}">EXPORT CSV ↓</a>
    </div>

    <form method="get" action="/admin" class="inline-grid" style="margin-bottom:16px">
      <input type="hidden" name="tab" value="keys">
      <div><input name="q" value="${htmlEsc(filter.q)}" placeholder="Search code, visitor, or note"></div>
      <div>
        <select name="kind">
          <option value="all" ${filter.kind === 'all' ? 'selected' : ''}>All Tiers</option>
          <option value="free" ${filter.kind === 'free' ? 'selected' : ''}>FREE Only</option>
          <option value="paid" ${filter.kind === 'paid' ? 'selected' : ''}>PAID Only</option>
        </select>
      </div>
      <div>
        <select name="status">
          <option value="all" ${filter.status === 'all' ? 'selected' : ''}>All Status</option>
          <option value="active" ${filter.status === 'active' ? 'selected' : ''}>Active</option>
          <option value="expired" ${filter.status === 'expired' ? 'selected' : ''}>Expired</option>
          <option value="revoked" ${filter.status === 'revoked' ? 'selected' : ''}>Revoked</option>
        </select>
      </div>
      <div><button class="btn btn-primary btn-sm">FILTER</button></div>
    </form>

    ${rows}
  `;
}
