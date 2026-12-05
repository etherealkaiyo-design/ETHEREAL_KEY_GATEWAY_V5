import { RazorpayPaymentProvider } from './razorpay.js';

export function getPaymentProvider(name = 'razorpay') {
  if (name === 'razorpay') return new RazorpayPaymentProvider();
  return null;
}
