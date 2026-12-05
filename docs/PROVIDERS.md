# Universal Verification Providers — V5 Guide

V5 separates verification logic into modular adapters under `src/providers/`:

1. **Signed Callback (`callback`)**
   - Best for providers/shorteners that fire a webhook or redirect callback with a secret.
   - Endpoint: `POST /api/v1/provider/verification-callback`
   - Header: `X-Gateway-Secret: <VERIFICATION_CALLBACK_SECRET>`
   - Body: `{"session_id": "<session_id>", "nonce": "<nonce>", "status": "completed"}`
   - Replay-protected: each `verification_sessions` row can be verified only once and expires after `verification_session_ttl_minutes`.

2. **Server-to-Server Status API (`api`)**
   - Best for providers with a documented JSON verification endpoint.
   - Configure `api_config_json` on the stage in `/admin?tab=free`:
     ```json
     {
       "api_endpoint": "https://provider.example/api/check?sid={session_id}",
       "http_method": "GET",
       "auth_header": "Authorization",
       "secret_env_key": "PROVIDER_API_KEY",
       "response_path": "data.verified",
       "success_value": "true",
       "timeout_ms": 5000
     }
     ```
   - Never expose `PROVIDER_API_KEY` to the frontend; Worker reads it from `env[secret_env_key]`.

3. **Timed Confirmation (`timed`) & Admin Manual (`manual`)**
   - For URL shorteners (e.g., URLKING-style or Linkvertise-style links without a public verification API) or social tasks where no server API is available.
   - Explicitly marks the stage as `Timed Confirmation` or `Admin Manual Verification` instead of faking cryptographic proof.

## Destination URL Placeholders

You can use these placeholders in any stage `destination_url`:
- `{session_id}` — unique verification session UUID
- `{nonce}` — per-session cryptographic nonce
- `{visitor}` — visitor UUID
- `{stage_id}` — stage ID
- `{callback_url}` — URL-encoded V5 callback endpoint
