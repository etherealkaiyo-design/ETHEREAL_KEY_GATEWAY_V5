import { isValidHttpUrl } from '../validation.js';
import { BaseVerificationProvider } from './base.js';

export class ApiVerificationProvider extends BaseVerificationProvider {
  getApiSettings() {
    let stageApi = {};
    try {
      stageApi = JSON.parse(this.stage?.api_config_json || '{}');
    } catch {
      stageApi = {};
    }
    const cfg = this.providerConfig || {};
    return {
      endpoint: stageApi.api_endpoint || cfg.api_endpoint || '',
      method: String(stageApi.http_method || cfg.http_method || 'GET').toUpperCase(),
      authHeader: stageApi.auth_header || cfg.auth_header || 'Authorization',
      secretEnvKey: stageApi.secret_env_key || cfg.secret_env_key || 'PROVIDER_API_KEY',
      responsePath: stageApi.response_path || cfg.response_path || 'verified',
      successValue: stageApi.success_value || cfg.success_value || 'true',
      timeoutMs: Math.max(1000, Math.min(10000, Number(stageApi.timeout_ms || cfg.timeout_ms || 5000))),
    };
  }

  async verifyStatus({ session, env }) {
    const api = this.getApiSettings();
    if (!isValidHttpUrl(api.endpoint)) {
      return { ok: false, reason: 'Provider API endpoint is not configured or invalid.' };
    }

    const endpointUrl = api.endpoint
      .replaceAll('{visitor}', encodeURIComponent(session.visitor_id))
      .replaceAll('{stage_id}', String(session.stage_id))
      .replaceAll('{session_id}', encodeURIComponent(session.id))
      .replaceAll('{nonce}', encodeURIComponent(session.nonce));

    const headers = { Accept: 'application/json' };
    const secret = api.secretEnvKey ? env[api.secretEnvKey] : '';
    if (api.authHeader && secret) {
      headers[api.authHeader] = api.authHeader.toLowerCase() === 'authorization' && !secret.startsWith('Bearer ')
        ? `Bearer ${secret}`
        : secret;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), api.timeoutMs);
    try {
      const fetchOpts = { method: api.method, headers, signal: ctrl.signal };
      if (api.method === 'POST') {
        headers['content-type'] = 'application/json';
        fetchOpts.body = JSON.stringify({
          visitor: session.visitor_id,
          stage_id: session.stage_id,
          session_id: session.id,
          nonce: session.nonce,
        });
      }
      const res = await fetch(endpointUrl, fetchOpts);
      if (!res.ok) {
        return { ok: false, reason: `Provider API returned HTTP ${res.status}` };
      }
      let data;
      try {
        data = await res.json();
      } catch {
        return { ok: false, reason: 'Provider API returned non-JSON response' };
      }
      const norm = this.normalizeProviderResponse(data, api.responsePath, api.successValue);
      if (!norm.verified) {
        return { ok: false, reason: norm.reason || 'Provider verification failed' };
      }
      return { ok: true, method: 'api', providerRef: String(data.id || data.ref || '') };
    } catch (e) {
      const msg = e?.name === 'AbortError' ? `Provider API timed out after ${api.timeoutMs}ms` : 'Provider API request failed';
      return { ok: false, reason: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  async testConfiguration({ env }) {
    const base = await super.testConfiguration();
    if (!base.ok) return base;
    const api = this.getApiSettings();
    if (!isValidHttpUrl(api.endpoint)) {
      return {
        ok: false,
        status: 'misconfigured',
        message: 'API endpoint URL is missing or invalid in stage/provider configuration.',
      };
    }
    if (api.secretEnvKey && !env[api.secretEnvKey]) {
      return {
        ok: false,
        status: 'warning',
        message: `Endpoint is valid, but secret '${api.secretEnvKey}' is not set in Worker secrets.`,
      };
    }
    return { ok: true, status: 'healthy', message: `API endpoint (${api.method}) and credentials look valid.` };
  }
}
