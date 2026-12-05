import { htmlEsc } from '../../security.js';

export function renderAdminPaid({ csrf, settings, plans, payments }) {
  const hiddenCsrf = `<input type="hidden" name="_csrf" value="${htmlEsc(csrf)}">`;
  const mode = settings.payment_mode || 'both';

  const planRows =
    plans
      .map((p) => {
        const dur = p.duration_minutes === 0 ? 'Lifetime' : `${Math.round(p.duration_minutes / 1440) || 1}d`;
        return `<div class="admin-row">
        <span>
          <span class="badge ${p.kind}">${htmlEsc(p.kind.toUpperCase())}</span>
          <span class="badge ${p.active ? 'active' : 'revoked'}">${p.active ? 'ACTIVE' : 'PAUSED'}</span>
          <b>${htmlEsc(p.name)}</b> — ₹${(p.price_paise / 100).toFixed(2)} (${dur})
          <small>Slug: ${htmlEsc(p.slug)} · ${htmlEsc(p.description)}</small>
        </span>
        <div class="admin-actions">
          <form method="post" action="/admin/plans/${p.id}/toggle">${hiddenCsrf}<button class="btn btn-secondary btn-sm">${p.active ? 'PAUSE' : 'ACTIVATE'}</button></form>
          ${p.kind === 'paid' ? `<form method="post" action="/admin/plans/${p.id}/delete" onsubmit="return confirm('Delete this plan?');">${hiddenCsrf}<button class="btn btn-danger btn-sm">DELETE</button></form>` : ''}
        </div>
      </div>`;
      })
      .join('') || '<p class="muted">No plans configured.</p>';

  const payRows =
    payments
      .map(
        (p) => `<div class="admin-row">
      <span>
        <span class="badge ${htmlEsc(p.status)}">${htmlEsc(p.status.toUpperCase())}</span>
        <b>#${p.id} · ${htmlEsc(p.order_ref)} · ₹${(p.amount_paise / 100).toFixed(2)}</b>
        <small>Ref: ${htmlEsc(p.reference)} · Provider: ${htmlEsc(p.provider)} · ${p.key_code ? `Key: ${htmlEsc(p.key_code)} · ` : ''}${htmlEsc(p.created_at.slice(0, 19).replace('T', ' '))}</small>
      </span>
      <div class="admin-actions">
        ${
          p.status === 'pending'
            ? `<form method="post" action="/admin/payments/${p.id}/approve">${hiddenCsrf}<button class="btn btn-accent btn-sm">APPROVE + ISSUE</button></form>
               <form method="post" action="/admin/payments/${p.id}/reject">${hiddenCsrf}<button class="btn btn-danger btn-sm">REJECT</button></form>`
            : ''
        }
      </div>
    </div>`
      )
      .join('') || '<p class="muted">No orders yet.</p>';

  return `
    <h2>PAID System Settings</h2>
    <form method="post" action="/admin/paid-settings" style="margin-bottom:24px">
      ${hiddenCsrf}
      <label class="checkrow"><input type="checkbox" name="paid_enabled" value="1" ${(settings.paid_enabled ?? '1') === '1' ? 'checked' : ''}> Enable PAID Key Store</label>
      <div class="inline-grid">
        <div>
          <label>Payment Mode</label>
          <select name="payment_mode">
            <option value="manual" ${mode === 'manual' ? 'selected' : ''}>Manual UPI only</option>
            <option value="automatic" ${mode === 'automatic' ? 'selected' : ''}>Automatic (Razorpay)</option>
            <option value="both" ${mode === 'both' ? 'selected' : ''}>Both Manual + Razorpay</option>
          </select>
        </div>
        <div><label>UPI ID</label><input name="upi_id" value="${htmlEsc(settings.upi_id || '')}" placeholder="yourname@upi"></div>
      </div>
      <button class="btn btn-primary btn-sm" style="margin-top:12px">SAVE PAID SETTINGS</button>
    </form>

    <h2>Create Paid Plan</h2>
    <form method="post" action="/admin/plans/add" style="margin-bottom:24px">
      ${hiddenCsrf}
      <div class="inline-grid">
        <div><label>Plan Name</label><input name="name" placeholder="e.g. Pro 30 Days" required></div>
        <div><label>Price (INR)</label><input name="price_rupees" type="number" min="1" step="0.01" value="99" required></div>
        <div><label>Duration (Days, 0 = Lifetime)</label><input name="duration_days" type="number" min="0" value="30" required></div>
        <div><label>Max Devices</label><input name="max_devices" type="number" min="1" max="10" value="1"></div>
      </div>
      <label>Description</label>
      <input name="description" placeholder="Short summary of this plan">
      <label>Benefits (comma-separated)</label>
      <input name="benefits" placeholder="Zero verification, 30 days validity, Telegram delivery">
      <button class="btn btn-accent btn-sm" style="margin-top:12px">CREATE PLAN</button>
    </form>

    <h2>Plans</h2>
    ${planRows}

    <h2 style="margin-top:24px">Orders &amp; Payments</h2>
    ${payRows}
  `;
}
