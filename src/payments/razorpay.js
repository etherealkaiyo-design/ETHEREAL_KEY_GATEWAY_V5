import { constantTime, macHex } from '../security.js';
import { BasePaymentProvider } from './base.js';

export class RazorpayPaymentProvider extends BasePaymentProvider {
  isConfigured(env) {
    return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  }

  async createOrder({ env, amountPaise, currency, receipt, notes }) {
    if (!this.isConfigured(env)) {
      return { ok: false, status: 503, error: 'Razorpay credentials not configured' };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          Authorization: 'Basic ' + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`),
          'content-type': 'application/json',
        },
        body: JSON.stringify({ amount: amountPaise, currency: currency || 'INR', receipt, notes }),
      });
      if (!res.ok) {
        return { ok: false, status: 502, error: 'Payment provider could not create order' };
      }
      const order = await res.json();
      return { ok: true, orderId: order.id, keyId: env.RAZORPAY_KEY_ID };
    } catch {
      return { ok: false, status: 502, error: 'Payment provider connection failed' };
    } finally {
      clearTimeout(timer);
    }
  }

  async verifyCheckout({ env, orderId, paymentId, signature }) {
    const secret = env.RAZORPAY_KEY_SECRET || '';
    if (!secret || !orderId || !paymentId || !signature) return false;
    const expected = await macHex(secret, `${orderId}|${paymentId}`);
    return await constantTime(expected, String(signature));
  }

  async verifyWebhook({ env, rawBody, signature }) {
    const secret = env.RAZORPAY_WEBHOOK_SECRET || '';
    if (!secret || !signature) return false;
    const expected = await macHex(secret, rawBody);
    return await constantTime(expected, String(signature));
  }

  async fetchOrderPaymentStatus({ env, orderId, minAmountPaise }) {
    if (!this.isConfigured(env)) return { ok: false, reason: 'Razorpay credentials not configured' };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}/payments`, {
        signal: ctrl.signal,
        headers: {
          Authorization: 'Basic ' + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`),
        },
      });
      if (!res.ok) return { ok: false, reason: `Razorpay API returned HTTP ${res.status}` };
      const data = await res.json();
      const captured = (data.items || []).find(
        (item) =>
          item.status === 'captured' &&
          item.order_id === orderId &&
          Number(item.amount || 0) >= Number(minAmountPaise || 0)
      );
      if (!captured) return { ok: false, reason: 'No captured payment found for this order yet.' };
      return { ok: true, paymentId: String(captured.id || '') };
    } catch {
      return { ok: false, reason: 'Failed to reach Razorpay API' };
    } finally {
      clearTimeout(timer);
    }
  }
}
