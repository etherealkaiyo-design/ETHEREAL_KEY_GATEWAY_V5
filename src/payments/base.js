export class BasePaymentProvider {
  async createOrder() {
    throw new Error('createOrder not implemented');
  }

  async verifyCheckout() {
    throw new Error('verifyCheckout not implemented');
  }

  async verifyWebhook() {
    throw new Error('verifyWebhook not implemented');
  }

  async fetchOrderPaymentStatus() {
    throw new Error('fetchOrderPaymentStatus not implemented');
  }
}
