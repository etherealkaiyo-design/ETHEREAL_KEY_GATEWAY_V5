import { htmlEsc } from '../security.js';
import { renderLayout } from './layout.js';

export function renderFreePage({ env, settings, progress, freeEnabled, existingKey, errorMsg, infoMsg }) {
  const appName = settings.app_name || env.APP_NAME || 'Ethereal Key Gateway';
  const pct = progress.totalCount ? Math.round((progress.verifiedCount / progress.totalCount) * 100) : 0;

  let content = '';
  if (!freeEnabled) {
    content = '<div class="notice error">FREE key generation is currently disabled by the administrator.</div>';
  } else if (existingKey) {
    content = `<div class="notice success">You already have an active FREE key: <a href="/key/${htmlEsc(existingKey.code)}"><b>${htmlEsc(existingKey.code)}</b></a></div>`;
  } else if (!progress.totalCount) {
    content = '<div class="notice">No verification stages are configured yet. Please check back later.</div>';
  } else {
    const stagesHtml = progress.stages
      .map((s) => {
        let badge = '<span class="badge locked">LOCKED</span>';
        let action = '<span class="muted" style="font-size:12px">Complete previous stage</span>';

        if (s.uiStatus === 'verified') {
          badge = `<span class="badge verified">VERIFIED (${htmlEsc((s.verification?.method || s.verification_mode).toUpperCase())})</span>`;
          action = '<span class="badge verified">DONE ✓</span>';
        } else if (s.uiStatus === 'ready' || s.uiStatus === 'failed') {
          badge = s.uiStatus === 'failed' ? '<span class="badge failed">RETRY NEEDED</span>' : '<span class="badge pending">READY</span>';
          action = `<form method="post" action="/free/stage/${s.id}/start"><button class="btn btn-primary btn-sm">OPEN STAGE ↗</button></form>`;
        } else if (s.uiStatus === 'pending') {
          badge = '<span class="badge pending">IN PROGRESS</span>';
          if (s.verification_mode === 'callback') {
            action = '<span class="badge pending">AWAITING CALLBACK</span>';
          } else if (s.verification_mode === 'manual') {
            action = '<span class="badge pending">AWAITING ADMIN</span>';
          } else {
            const btnText = s.verification_mode === 'api' ? 'VERIFY WITH PROVIDER ✓' : 'CONFIRM COMPLETION ✓';
            action = `<div style="display:flex;gap:6px;flex-wrap:wrap"><form method="post" action="/free/stage/${s.id}/verify"><button class="btn btn-accent btn-sm">${btnText}</button></form><form method="post" action="/free/stage/${s.id}/start"><button class="btn btn-secondary btn-sm">RE-OPEN ↗</button></form></div>`;
          }
        }

        const modeLabel =
          s.verification_mode === 'callback'
            ? 'Automatic Provider Callback'
            : s.verification_mode === 'api'
            ? 'Server-Side API Verification'
            : s.verification_mode === 'manual'
            ? 'Admin Manual Verification'
            : `Timed Confirmation (${s.wait_seconds}s min)`;

        return `<div class="stage-item ${s.uiStatus === 'locked' ? 'locked' : ''}">
          <div class="stage-meta">
            <div><b>${s.index}. ${htmlEsc(s.title)}</b> ${badge}</div>
            ${s.description ? `<p>${htmlEsc(s.description)}</p>` : ''}
            <p>${htmlEsc(modeLabel)}</p>
          </div>
          <div>${action}</div>
        </div>`;
      })
      .join('');

    const claimBtn = progress.allVerified
      ? '<form method="post" action="/free/claim"><button class="btn btn-accent btn-block">GENERATE FREE KEY →</button></form>'
      : '<button class="btn btn-secondary btn-block disabled" disabled>COMPLETE ALL STAGES TO UNLOCK KEY</button>';

    content = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px">
        <span>Verification Progress</span>
        <b>${progress.verifiedCount} / ${progress.totalCount} (${pct}%)</b>
      </div>
      <div class="progress-wrap"><div class="progress-bar" style="width:${pct}%"></div></div>
      ${stagesHtml}
      <div style="margin-top:16px">${claimBtn}</div>
    `;
  }

  const body = `<section class="card">
    <div class="eyebrow"><span>// FREE KEY GATEWAY</span><span>${progress.verifiedCount}/${progress.totalCount} VERIFIED</span></div>
    <h1>Free Key Verification</h1>
    <p class="muted">Stages unlock sequentially. Progress is saved automatically to your session.</p>
    ${errorMsg ? `<div class="notice error">${htmlEsc(errorMsg)}</div>` : ''}
    ${infoMsg ? `<div class="notice success">${htmlEsc(infoMsg)}</div>` : ''}
    ${content}
  </section>`;

  return renderLayout({
    env,
    title: `Free Key — ${appName}`,
    appName,
    footerText: settings.footer_text || 'ETHEREAL // ACCESS GATEWAY V5',
    activeNav: 'free',
    narrow: true,
    body,
  });
}
