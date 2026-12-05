import { htmlEsc } from '../security.js';
import { renderLayout } from './layout.js';

export function renderHomePage({ env, settings, freePlan, paidPlans, stageCount, stats }) {
  const appName = settings.app_name || env.APP_NAME || 'Ethereal Key Gateway';
  const freeEnabled = (settings.free_enabled ?? '1') === '1';
  const paidEnabled = (settings.paid_enabled ?? '1') === '1';
  const maintenance = (settings.maintenance_mode ?? '0') === '1';
  const supportUrl = settings.support_url || '';
  const tgUrl = settings.telegram_url || '';

  const maintenanceBanner = maintenance
    ? '<div class="notice error">Gateway maintenance mode is active. Some actions may be temporarily paused.</div>'
    : '';

  const paidPreview =
    paidEnabled && paidPlans.length
      ? paidPlans
          .slice(0, 3)
          .map((p) => {
            let benefits = [];
            try {
              benefits = JSON.parse(p.benefits_json || '[]');
            } catch {
              benefits = [];
            }
            const dur = p.duration_minutes === 0 ? 'Lifetime' : `${Math.round(p.duration_minutes / 1440) || 1} Day(s)`;
            return `<div class="plan-card"><div><span class="badge paid">${htmlEsc(dur)}</span><h3>${htmlEsc(p.name)}</h3><div class="price">₹${(p.price_paise / 100).toFixed(2)}</div><p class="muted">${htmlEsc(p.description)}</p><ul class="benefits">${benefits.map((b) => `<li>${htmlEsc(b)}</li>`).join('')}</ul></div><a class="btn btn-primary btn-block" href="/paid?plan=${p.id}">SELECT PLAN →</a></div>`;
          })
          .join('')
      : '<div class="notice">No paid plans are currently active.</div>';

  const body = `
    ${maintenanceBanner}
    <section class="card" id="home">
      <div class="eyebrow"><span>// ${htmlEsc(appName.toUpperCase())}</span><span class="pill-online">● V5 ONLINE</span></div>
      <div class="hero-grid">
        <div>
          <div class="identity">
            <img src="/assets/profile.jpg" alt="${htmlEsc(appName)}">
            <div>
              <h1>${htmlEsc(appName)}</h1>
              <p class="muted">Universal FREE &amp; PAID Key Distribution Platform</p>
            </div>
          </div>
          <p class="muted">Obtain verified access keys instantly through our multi-provider verification pipeline or direct payment checkout.</p>
          <div class="cta-row">
            ${freeEnabled ? '<a class="btn btn-accent" href="/free">GET FREE KEY →</a>' : '<span class="btn btn-secondary disabled">FREE KEYS PAUSED</span>'}
            ${paidEnabled ? '<a class="btn btn-primary" href="/paid">VIEW PAID PLANS</a>' : ''}
          </div>
        </div>
        <div class="stats-grid">
          <div class="stat-box"><b>${stageCount}</b><small>FREE STAGES</small></div>
          <div class="stat-box"><b>${paidPlans.length}</b><small>PAID PLANS</small></div>
          <div class="stat-box"><b>${stats.activeKeys}</b><small>ACTIVE KEYS</small></div>
        </div>
      </div>
    </section>

    <section class="card" id="free-section">
      <div class="eyebrow"><span>// FREE ACCESS</span><span>${freeEnabled ? '● AVAILABLE' : '● PAUSED'}</span></div>
      <h2>Free Key System</h2>
      <p class="muted">${freePlan ? htmlEsc(freePlan.description) : 'Complete the configured verification stages in sequence to unlock a free access key.'}</p>
      <div class="cta-row">
        <a class="btn btn-accent" href="/free">START VERIFICATION (${stageCount} STAGES) →</a>
      </div>
    </section>

    <section class="card" id="paid-section">
      <div class="eyebrow"><span>// PREMIUM ACCESS</span><span>${paidEnabled ? '● INSTANT' : '● PAUSED'}</span></div>
      <h2>Paid Key Plans</h2>
      <div class="grid-3">${paidPreview}</div>
    </section>

    <section class="card" id="features">
      <div class="eyebrow"><span>// PLATFORM</span><span>V5 ARCHITECTURE</span></div>
      <h2>Why Ethereal V5</h2>
      <div class="grid-3">
        <div class="feature-card"><h3>Universal Verification</h3><p class="muted">Supports signed callbacks, server-to-server status APIs, and sequential stage locking.</p></div>
        <div class="feature-card"><h3>Verified Payments</h3><p class="muted">Server-side Razorpay signature &amp; webhook verification with interrupted order recovery.</p></div>
        <div class="feature-card"><h3>Telegram Sync</h3><p class="muted">Link your Telegram account with /getkey for automatic key delivery and /mykey lookup.</p></div>
      </div>
    </section>

    <section class="card" id="how-it-works">
      <div class="eyebrow"><span>// WORKFLOW</span><span>3 STEPS</span></div>
      <h2>How It Works</h2>
      <div class="grid-3">
        <div class="feature-card"><h3>1. Choose Tier</h3><p class="muted">Select Free Verification or an instant Paid Plan.</p></div>
        <div class="feature-card"><h3>2. Complete Verification</h3><p class="muted">Pass each stage in order or complete verified payment checkout.</p></div>
        <div class="feature-card"><h3>3. Receive Key</h3><p class="muted">Copy your key directly on-screen or receive it automatically via Telegram.</p></div>
      </div>
    </section>

    <section class="card" id="faq">
      <div class="eyebrow"><span>// FAQ</span><span>HELP</span></div>
      <h2>Frequently Asked Questions</h2>
      <details class="faq"><summary>Why are later verification stages locked?</summary><p>Stages must be completed sequentially in order so progress is tracked and verified accurately.</p></details>
      <details class="faq"><summary>What if my Razorpay payment completes but the page closes?</summary><p>Visit the Paid Key page and use the Payment Recovery button, or check /mykey in the Telegram bot.</p></details>
      <details class="faq"><summary>How do I reset a device-bound key?</summary><p>Link your Telegram via /getkey and run /resetkey, or contact support if your self-service limit is reached.</p></details>
    </section>

    <section class="card" id="support">
      <div class="eyebrow"><span>// SUPPORT</span><span>TELEGRAM</span></div>
      <h2>Support &amp; Telegram Bot</h2>
      <p class="muted">Need help with a payment, key, or device reset? Connect with our Telegram bot or support channel.</p>
      <div class="cta-row">
        ${tgUrl ? `<a class="btn btn-primary" href="${htmlEsc(tgUrl)}" target="_blank" rel="noopener">OPEN TELEGRAM ↗</a>` : ''}
        ${supportUrl ? `<a class="btn btn-secondary" href="${htmlEsc(supportUrl)}" target="_blank" rel="noopener">SUPPORT DESK ↗</a>` : ''}
      </div>
    </section>
  `;

  return renderLayout({
    env,
    title: `${appName} — Key Gateway V5`,
    appName,
    footerText: settings.footer_text || 'ETHEREAL // ACCESS GATEWAY V5',
    activeNav: 'home',
    body,
  });
}
