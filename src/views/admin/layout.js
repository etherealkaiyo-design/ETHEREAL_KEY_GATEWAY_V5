import { htmlEsc } from '../../security.js';
import { renderLayout } from '../layout.js';

export function renderAdminLogin({ env, error = '' }) {
  const body = `<section class="card">
    <div class="eyebrow"><span>ADMIN // 管理認証</span><span>SECURE LOGIN</span></div>
    <h1>Administrator Login</h1>
    <p class="muted">Sign in with your administrator credentials.</p>
    ${error ? `<div class="notice error">${htmlEsc(error)}</div>` : ''}
    <form method="post" action="/admin/login">
      <label>Username</label>
      <input name="username" autocomplete="username" required>
      <label>Password</label>
      <input name="password" type="password" autocomplete="current-password" required>
      <button class="btn btn-primary btn-block" style="margin-top:16px">SIGN IN</button>
    </form>
  </section>`;

  return renderLayout({
    env,
    title: 'Admin Login — Ethereal Key Gateway V5',
    isAdmin: true,
    narrow: true,
    body,
  });
}

export function renderAdminShell({ env, settings, csrf, tab, notice = '', error = '', bodyHtml }) {
  const tabs = [
    ['overview', 'Overview'],
    ['free', 'Free & Stages'],
    ['paid', 'Paid & Plans'],
    ['keys', 'Keys'],
    ['telegram', 'Telegram'],
    ['settings', 'General'],
    ['audit', 'Audit Logs'],
  ];

  const tabNav = `<div class="admin-tabs">${tabs
    .map(([id, label]) => `<a href="/admin?tab=${id}" class="${tab === id ? 'active' : ''}">${htmlEsc(label)}</a>`)
    .join('')}</div>`;

  const body = `<section class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
      <div>
        <div class="eyebrow" style="margin-bottom:6px;padding-bottom:6px"><span>CONTROL CENTER // V5</span></div>
        <h1 style="margin:0">Gateway Admin</h1>
      </div>
      <div class="admin-actions">
        <form method="post" action="/admin/logout-all"><input type="hidden" name="_csrf" value="${htmlEsc(csrf)}"><button class="btn btn-secondary btn-sm">LOG OUT ALL</button></form>
        <form method="post" action="/admin/logout"><input type="hidden" name="_csrf" value="${htmlEsc(csrf)}"><button class="btn btn-secondary btn-sm">LOG OUT</button></form>
      </div>
    </div>
    ${tabNav}
    ${notice ? `<div class="notice success">${htmlEsc(notice)}</div>` : ''}
    ${error ? `<div class="notice error">${htmlEsc(error)}</div>` : ''}
    ${bodyHtml}
  </section>`;

  return renderLayout({
    env,
    title: `Admin — ${settings.app_name || 'Ethereal V5'}`,
    appName: settings.app_name,
    footerText: settings.footer_text || 'ETHEREAL // ACCESS GATEWAY V5',
    isAdmin: true,
    body,
  });
}
