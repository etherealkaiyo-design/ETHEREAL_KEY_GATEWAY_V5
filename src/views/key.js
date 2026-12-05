import { htmlEsc } from '../security.js';
import { renderLayout } from './layout.js';

export function renderKeyPage({ env, settings, key }) {
  const appName = settings.app_name || env.APP_NAME || 'Ethereal Key Gateway';
  const expired = key.expires_at && Date.parse(key.expires_at) <= Date.now();
  const statusLabel = expired ? 'EXPIRED' : String(key.status || 'active').toUpperCase();

  const body = `<section class="card">
    <div class="eyebrow"><span>ACCESS KEY READY</span><span class="pill-online">● ${htmlEsc(statusLabel)}</span></div>
    <h1>Your Access Key</h1>
    <div class="keycode" id="key">${htmlEsc(key.code)}</div>
    <div class="console">&gt; SYSTEM_BOOT: OK<br>&gt; KEY_TIER: ${htmlEsc(key.kind.toUpperCase())}<br>&gt; STATUS: ${htmlEsc(statusLabel)}<br>&gt; EXPIRY: ${key.expires_at ? htmlEsc(key.expires_at) : 'LIFETIME'}</div>
    <div class="stats-grid" style="margin-bottom:16px">
      <div class="stat-box"><b>${htmlEsc(key.kind.toUpperCase())}</b><small>TYPE</small></div>
      <div class="stat-box"><b>${htmlEsc(statusLabel)}</b><small>STATUS</small></div>
      <div class="stat-box"><b>${key.expires_at ? htmlEsc(key.expires_at.slice(0, 10)) : 'LIFETIME'}</b><small>EXPIRES</small></div>
    </div>
    <button class="btn btn-primary btn-block" onclick="navigator.clipboard.writeText(document.getElementById('key').innerText);this.innerText='COPIED ✓'">COPY KEY</button>
    <a class="btn btn-secondary btn-block" href="/" style="margin-top:10px">BACK TO HOME</a>
  </section>`;

  return renderLayout({
    env,
    title: `Access Key — ${appName}`,
    appName,
    footerText: settings.footer_text || 'ETHEREAL // ACCESS GATEWAY V5',
    narrow: true,
    body,
  });
}
