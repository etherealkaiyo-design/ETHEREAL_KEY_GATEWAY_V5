import { BaseVerificationProvider } from './base.js';

export class CustomVerificationProvider extends BaseVerificationProvider {
  async verifyStatus({ session }) {
    const mode = this.mode;
    if (mode === 'manual') {
      return {
        ok: false,
        requiresManualApproval: true,
        reason: 'This stage requires administrator approval.',
      };
    }
    if (mode === 'redirect') {
      return {
        ok: false,
        reason: 'Redirect-only stages cannot be self-confirmed without a provider callback or timed mode.',
      };
    }
    if (mode === 'timed') {
      const minWait = Math.max(0, Number(this.stage?.wait_seconds || 0));
      const startedMs = Date.parse(session.started_at || '');
      const elapsedSec = Number.isFinite(startedMs) ? (Date.now() - startedMs) / 1000 : 0;
      if (elapsedSec < minWait) {
        return {
          ok: false,
          remainingSeconds: Math.ceil(minWait - elapsedSec),
          reason: `Please complete the destination link and wait ${Math.ceil(minWait - elapsedSec)}s before confirming.`,
        };
      }
      return { ok: true, method: 'timed', providerRef: '' };
    }
    return { ok: false, reason: `Unsupported mode '${mode}' for custom provider.` };
  }
}
