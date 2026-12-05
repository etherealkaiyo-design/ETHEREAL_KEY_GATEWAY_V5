import { isValidHttpUrl } from '../validation.js';

export class BaseVerificationProvider {
  constructor(stage, providerConfig = null) {
    this.stage = stage;
    this.providerConfig = providerConfig;
  }

  get mode() {
    return this.stage?.verification_mode || 'timed';
  }

  createVerificationSession({ visitorId, sessionId, nonce }) {
    return {
      sessionId,
      visitorId,
      stageId: this.stage.id,
      nonce,
      mode: this.mode,
    };
  }

  getRedirectUrl({ visitorId, sessionId, nonce, baseUrl }) {
    const raw = String(this.stage.destination_url || '').trim();
    if (!isValidHttpUrl(raw)) return null;
    const callbackUrl = `${baseUrl}/api/v1/provider/verification-callback`;
    return raw
      .replaceAll('{visitor}', encodeURIComponent(visitorId))
      .replaceAll('{stage_id}', String(this.stage.id))
      .replaceAll('{step_id}', String(this.stage.id))
      .replaceAll('{session_id}', encodeURIComponent(sessionId))
      .replaceAll('{nonce}', encodeURIComponent(nonce))
      .replaceAll('{callback_url}', encodeURIComponent(callbackUrl));
  }

  async verifyCallback() {
    return { ok: false, reason: 'Callback verification is not enabled for this stage.' };
  }

  async verifyStatus() {
    return { ok: false, reason: 'Server-side API status verification is not configured for this stage.' };
  }

  normalizeProviderResponse(raw, responsePath = '', expectedValue = 'true') {
    if (!raw || typeof raw !== 'object') {
      return { verified: false, reason: 'Invalid provider response payload' };
    }
    if (!responsePath) {
      const val = raw.verified ?? raw.completed ?? raw.status;
      const ok = val === true || String(val).toLowerCase() === 'true' || String(val).toLowerCase() === 'completed';
      return { verified: ok, value: val, reason: ok ? '' : 'Provider reported incomplete' };
    }
    const parts = String(responsePath).split('.').filter(Boolean);
    let cur = raw;
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object') {
        cur = undefined;
        break;
      }
      cur = cur[p];
    }
    const ok = String(cur ?? '').toLowerCase() === String(expectedValue ?? 'true').toLowerCase();
    return { verified: ok, value: cur, reason: ok ? '' : `Expected ${responsePath}=${expectedValue}, got ${String(cur)}` };
  }

  async testConfiguration() {
    const valid = isValidHttpUrl(this.stage?.destination_url);
    return {
      ok: valid,
      status: valid ? 'healthy' : 'error',
      message: valid ? 'Destination URL is valid.' : 'Destination URL must be a valid http/https URL.',
    };
  }
}
