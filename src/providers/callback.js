import { constantTime } from '../security.js';
import { BaseVerificationProvider } from './base.js';

export class CallbackVerificationProvider extends BaseVerificationProvider {
  async verifyCallback({ req, payload, session, env }) {
    const secretEnvKey = this.stage?.callback_secret_env || 'VERIFICATION_CALLBACK_SECRET';
    const expectedSecret = env[secretEnvKey] || '';
    const providedSecret = req.headers.get('X-Gateway-Secret') || payload?.secret || '';

    if (!expectedSecret) {
      return { ok: false, status: 503, reason: `Secret ${secretEnvKey} is not configured in Worker secrets.` };
    }
    if (!(await constantTime(providedSecret, expectedSecret))) {
      return { ok: false, status: 401, reason: 'Invalid callback authentication secret.' };
    }
    if (!session) {
      return { ok: false, status: 404, reason: 'Verification session not found.' };
    }
    if (session.status === 'verified') {
      return { ok: false, status: 409, reason: 'Verification session already completed (replay blocked).' };
    }
    if (session.expires_at && Date.parse(session.expires_at) <= Date.now()) {
      return { ok: false, status: 410, reason: 'Verification session expired.' };
    }
    if (payload?.nonce && !(await constantTime(String(payload.nonce), session.nonce))) {
      return { ok: false, status: 403, reason: 'Session nonce mismatch.' };
    }
    const statusVal = String(payload?.status || 'completed').toLowerCase();
    if (!['completed', 'verified', 'success', 'ok'].includes(statusVal)) {
      return { ok: false, status: 400, reason: `Callback status '${statusVal}' is not a completion status.` };
    }
    return { ok: true, method: 'callback', providerRef: String(payload?.provider_ref || payload?.tx_id || '') };
  }

  async testConfiguration({ env }) {
    const base = await super.testConfiguration();
    if (!base.ok) return base;
    const secretEnvKey = this.stage?.callback_secret_env || 'VERIFICATION_CALLBACK_SECRET';
    if (!env[secretEnvKey]) {
      return {
        ok: false,
        status: 'misconfigured',
        message: `Worker secret '${secretEnvKey}' is missing. Set it before using callback mode.`,
      };
    }
    return { ok: true, status: 'healthy', message: `Callback secret '${secretEnvKey}' is configured.` };
  }
}
