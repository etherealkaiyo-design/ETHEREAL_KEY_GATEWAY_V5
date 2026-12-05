import { htmlEsc, securityHeaders } from '../security.js';

export function renderLayout({
  env,
  title,
  description = 'Secure FREE & PAID license key distribution gateway.',
  appName,
  footerText = 'ETHEREAL // ACCESS GATEWAY V5',
  activeNav = 'home',
  isAdmin = false,
  narrow = false,
  body,
}) {
  const brandTitle = appName || env.APP_NAME || 'Ethereal Key Gateway';
  const adminCss = isAdmin ? '<link rel="stylesheet" href="/admin.css">' : '';
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${htmlEsc(title || brandTitle)}</title><meta name="description" content="${htmlEsc(description)}"><link rel="stylesheet" href="/style.css">${adminCss}</head><body><div class="dust"></div><header class="topbar"><div class="topbar-inner"><a class="brand" href="/"><img src="/assets/profile.jpg" alt="${htmlEsc(brandTitle)} logo"><span>${htmlEsc(brandTitle)}<small>幽玄 • UNIVERSAL KEY GATEWAY V5</small></span></a><nav class="nav-links" aria-label="Primary"><a href="/" class="${activeNav === 'home' ? 'active' : ''}">Home</a><a href="/free" class="${activeNav === 'free' ? 'active' : ''}">Free Key</a><a href="/paid" class="${activeNav === 'paid' ? 'active' : ''}">Paid Plans</a><a href="/#faq">FAQ</a><a href="/#support">Support</a><a href="/free" class="nav-cta">Get Key</a></nav></div></header><main class="${narrow ? 'narrow' : ''}">${body}</main><footer>${htmlEsc(footerText)}</footer></body></html>`,
    {
      headers: securityHeaders(
        { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
        { isHtml: true, isAdmin }
      ),
    }
  );
}
