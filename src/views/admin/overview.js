import { htmlEsc } from '../../security.js';

export function renderAdminOverview({ stats, recentAudit, tgConfigured }) {
  const auditRows =
    recentAudit
      .map(
        (a) => `<div class="admin-row">
      <span>
        <span class="badge">${htmlEsc(a.actor_type.toUpperCase())}</span>
        <b>${htmlEsc(a.action)}</b>
        <small>${htmlEsc(a.target_type)} ${htmlEsc(a.target_id)} · ${htmlEsc(a.created_at.slice(0, 19).replace('T', ' '))}</small>
      </span>
    </div>`
      )
      .join('') || '<p class="muted">No recent activity.</p>';

  return `
    <div class="admin-stats">
      <div class="stat-box"><b>${stats.totalKeys}</b><small>TOTAL KEYS</small></div>
      <div class="stat-box"><b>${stats.activeKeys}</b><small>ACTIVE KEYS</small></div>
      <div class="stat-box"><b>${stats.expiredKeys}</b><small>EXPIRED KEYS</small></div>
      <div class="stat-box"><b>${stats.revokedKeys}</b><small>REVOKED KEYS</small></div>
      <div class="stat-box"><b>${stats.freeKeys}</b><small>FREE KEYS</small></div>
      <div class="stat-box"><b>${stats.paidKeys}</b><small>PAID KEYS</small></div>
      <div class="stat-box"><b>${stats.totalPayments}</b><small>TOTAL PAYMENTS</small></div>
      <div class="stat-box"><b>${stats.pendingPayments}</b><small>PENDING PAY</small></div>
      <div class="stat-box"><b>${stats.activeStages}</b><small>ACTIVE STAGES</small></div>
      <div class="stat-box"><b>${tgConfigured ? 'ON' : 'OFF'}</b><small>TELEGRAM BOT</small></div>
    </div>
    <h2>Recent Activity</h2>
    ${auditRows}
  `;
}
