import { htmlEsc } from '../security.js';
import { renderLayout } from './layout.js';

export function renderPaidPage({ env, settings, plans, selectedPlanId, latestPayment, queryStatus, errorMsg }) {
  const appName = settings.app_name || env.APP_NAME || 'Ethereal Key Gateway';
  const paidEnabled = (settings.paid_enabled ?? '1') === '1';
  const paymentMode = settings.payment_mode || 'both';
  const upiId = settings.upi_id || '';
  const manual = ['manual', 'both'].includes(paymentMode);
  const auto = ['automatic', 'both'].includes(paymentMode);

  const selectedPlan = plans.find((p) => p.id === Number(selectedPlanId)) || plans[0] || null;

  let banner = '';
  if (errorMsg) banner = `<div class="notice error">${htmlEsc(errorMsg)}</div>`;
  else if (queryStatus === 'pending') banner = '<div class="notice">Payment submitted! Awaiting administrator verification.</div>';
  else if (queryStatus === 'already_pending') banner = '<div class="notice">You already have a pending manual payment awaiting review.</div>';
  else if (queryStatus === 'duplicate') banner = '<div class="notice error">This payment reference / UTR has already been submitted.</div>';
  else if (queryStatus === 'not_captured') banner = '<div class="notice">Razorpay has not captured this order yet. Try again shortly.</div>';
  else if (latestPayment?.status === 'paid' && latestPayment?.key_code) {
    banner = `<div class="notice success">Your latest paid key is ready: <a href="/key/${htmlEsc(latestPayment.key_code)}"><b>${htmlEsc(latestPayment.key_code)}</b></a></div>`;
  } else if (latestPayment?.status === 'failed' || latestPayment?.status === 'cancelled') {
    banner = `<div class="notice error">Last payment (${htmlEsc(latestPayment.reference)}) status: ${htmlEsc(latestPayment.status.toUpperCase())}. ${htmlEsc(latestPayment.review_note || '')}</div>`;
  }

  let content = '';
  if (!paidEnabled) {
    content = '<div class="notice error">PAID key purchases are currently paused.</div>';
  } else if (!plans.length) {
    content = '<div class="notice">No paid plans are currently configured.</div>';
  } else {
    const planCards = plans
      .map((p) => {
        let benefits = [];
        try {
          benefits = JSON.parse(p.benefits_json || '[]');
        } catch {
          benefits = [];
        }
        const dur = p.duration_minutes === 0 ? 'Lifetime' : `${Math.round(p.duration_minutes / 1440) || 1} Day(s)`;
        const isSel = selectedPlan && p.id === selectedPlan.id;
        return `<div class="plan-card ${isSel ? 'selected' : ''}">
          <div>
            <span class="badge paid">${htmlEsc(dur)}</span>
            <h3>${htmlEsc(p.name)}</h3>
            <div class="price">₹${(p.price_paise / 100).toFixed(2)}</div>
            <p class="muted">${htmlEsc(p.description)}</p>
            <ul class="benefits">${benefits.map((b) => `<li>${htmlEsc(b)}</li>`).join('')}</ul>
          </div>
          <a class="btn ${isSel ? 'btn-accent' : 'btn-secondary'} btn-block" href="/paid?plan=${p.id}">${isSel ? 'SELECTED ✓' : 'CHOOSE PLAN'}</a>
        </div>`;
      })
      .join('');

    const rzpSection =
      auto && env.RAZORPAY_KEY_ID && selectedPlan
        ? `<button class="btn btn-primary btn-block" id="rzp-pay-btn" type="button">PAY ₹${(selectedPlan.price_paise / 100).toFixed(2)} WITH RAZORPAY →</button>
           <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
           <script>
           document.getElementById('rzp-pay-btn').onclick = async () => {
             const b = document.getElementById('rzp-pay-btn');
             b.disabled = true; b.innerText = 'CREATING ORDER...';
             try {
               const res = await fetch('/paid/create-order', {
                 method: 'POST',
                 headers: { 'content-type': 'application/json' },
                 body: JSON.stringify({ plan_id: ${selectedPlan.id} })
               });
               const o = await res.json();
               if (!res.ok) throw new Error(o.error || 'Failed to create order');
               new Razorpay({
                 key: o.key_id, amount: o.amount, currency: o.currency, name: o.name, order_id: o.order_id,
                 handler: async (x) => {
                   const f = new FormData();
                   f.append('order_id', x.razorpay_order_id);
                   f.append('payment_id', x.razorpay_payment_id);
                   f.append('signature', x.razorpay_signature);
                   const v = await fetch('/paid/checkout/success', { method: 'POST', body: f });
                   const vd = await v.json();
                   if (!v.ok) throw new Error(vd.error || 'Verification failed');
                   location.href = vd.url;
                 },
                 modal: { ondismiss: () => { b.disabled = false; b.innerText = 'PAY WITH RAZORPAY →'; } }
               }).open();
             } catch (e) {
               alert(e.message); b.disabled = false; b.innerText = 'PAY WITH RAZORPAY →';
             }
           };
           </script>`
        : auto
        ? '<div class="notice">Automatic Razorpay checkout requires RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Worker secrets.</div>'
        : '';

    const recoverySection =
      latestPayment?.status === 'pending' && latestPayment?.provider === 'razorpay' && latestPayment?.provider_order_id && env.RAZORPAY_KEY_ID
        ? `<form method="post" action="/paid/verify-order" style="margin-top:10px"><input type="hidden" name="order_id" value="${htmlEsc(latestPayment.provider_order_id)}"><button class="btn btn-secondary btn-block">RECOVER INTERRUPTED RAZORPAY PAYMENT ↻</button></form>`
        : '';

    const manualSection =
      manual && selectedPlan
        ? `<form method="post" action="/paid/request" style="margin-top:16px">
            <input type="hidden" name="plan_id" value="${selectedPlan.id}">
            ${upiId ? `<p class="muted">Send <b>₹${(selectedPlan.price_paise / 100).toFixed(2)}</b> to UPI ID: <b>${htmlEsc(upiId)}</b></p>` : ''}
            <label>Payment Reference / UTR</label>
            <input name="reference" minlength="4" maxlength="120" placeholder="Enter your UPI UTR / Transaction ID" required>
            <button class="btn btn-accent btn-block" style="margin-top:12px">SUBMIT MANUAL PAYMENT FOR APPROVAL →</button>
          </form>`
        : '';

    content = `
      <div class="grid-3" style="margin-bottom:20px">${planCards}</div>
      ${selectedPlan ? `<div class="card" style="margin-bottom:0"><h3>Checkout: ${htmlEsc(selectedPlan.name)} (₹${(selectedPlan.price_paise / 100).toFixed(2)})</h3>${rzpSection}${recoverySection}${manualSection}</div>` : ''}
    `;
  }

  const body = `<section class="card">
    <div class="eyebrow"><span>// PAID KEY STORE</span><span>VERIFIED CHECKOUT</span></div>
    <h1>Paid Key Plans</h1>
    <p class="muted">Keys are issued automatically after server-side payment verification.</p>
    ${banner}
    ${content}
  </section>`;

  return renderLayout({
    env,
    title: `Paid Plans — ${appName}`,
    appName,
    footerText: settings.footer_text || 'ETHEREAL // ACCESS GATEWAY V5',
    activeNav: 'paid',
    body,
  });
}
