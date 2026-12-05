import { htmlEsc } from '../../security.js';

export function renderAdminAudit({ logs }) {
  const rows =
    logs
      .map(
        (l) => `<div class="admin-row">
      <span>
        <span class="badge">${htmlEsc(l.actor_type.toUpperCase())}</span>
        <b>${htmlEsc(l.action)}</b>
        <small>Actor: ${htmlEsc(l.actor_id || '-')} · Target: ${htmlEsc(l.target_type || '-')} ${htmlEsc(l.target_id || '')} · ${htmlEsc(l.created_at.slice(0, 19).replace('T', ' '))}</small>
        <small>${htmlEsc(l.details_json || '{}')}</small>
      </span>
    </div>`
      )
      .join('') || '<p class="muted">No audit logs recorded yet.</p>';

  return `<h2>Audit Logs (Latest 100)</h2>${rows}`;
}
