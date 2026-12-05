-- ETHEREAL KEY GATEWAY V5 — Complete Normalized D1 Schema

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_token ON admin_sessions(token_hash, expires_at);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_admin ON admin_sessions(admin_id, revoked_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('free', 'paid')),
  description TEXT NOT NULL DEFAULT '',
  benefits_json TEXT NOT NULL DEFAULT '[]',
  price_paise INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'INR',
  duration_minutes INTEGER NOT NULL DEFAULT 1440,
  max_devices INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plans_kind_active ON plans(kind, active, sort_order);

CREATE TABLE IF NOT EXISTS visitors (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'url_shortener',
  adapter_type TEXT NOT NULL CHECK (adapter_type IN ('callback', 'api', 'custom', 'manual')),
  base_url TEXT NOT NULL DEFAULT '',
  api_endpoint TEXT NOT NULL DEFAULT '',
  http_method TEXT NOT NULL DEFAULT 'GET',
  auth_header TEXT NOT NULL DEFAULT '',
  secret_env_key TEXT NOT NULL DEFAULT '',
  response_path TEXT NOT NULL DEFAULT '',
  success_value TEXT NOT NULL DEFAULT 'true',
  timeout_ms INTEGER NOT NULL DEFAULT 5000,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verification_stages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  destination_url TEXT NOT NULL,
  provider_id INTEGER,
  provider_type TEXT NOT NULL DEFAULT 'custom',
  verification_mode TEXT NOT NULL DEFAULT 'callback' CHECK (verification_mode IN ('callback', 'api', 'redirect', 'manual', 'timed')),
  wait_seconds INTEGER NOT NULL DEFAULT 5,
  retry_limit INTEGER NOT NULL DEFAULT 3,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  callback_secret_env TEXT NOT NULL DEFAULT 'VERIFICATION_CALLBACK_SECRET',
  api_config_json TEXT NOT NULL DEFAULT '{}',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  last_health_status TEXT NOT NULL DEFAULT 'unknown',
  last_error TEXT NOT NULL DEFAULT '',
  last_tested_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (provider_id) REFERENCES provider_configs(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_stages_active_order ON verification_stages(active, sort_order, id);

CREATE TABLE IF NOT EXISTS verification_sessions (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  stage_id INTEGER NOT NULL,
  session_token_hash TEXT NOT NULL UNIQUE,
  nonce TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed', 'expired')),
  verification_method TEXT NOT NULL DEFAULT '',
  provider_ref TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  verified_at TEXT,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE,
  FOREIGN KEY (stage_id) REFERENCES verification_stages(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ver_sessions_visitor_stage ON verification_sessions(visitor_id, stage_id, status);
CREATE INDEX IF NOT EXISTS idx_ver_sessions_expires ON verification_sessions(expires_at);

CREATE TABLE IF NOT EXISTS verifications (
  visitor_id TEXT NOT NULL,
  stage_id INTEGER NOT NULL,
  session_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'failed')),
  method TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  verified_at TEXT,
  PRIMARY KEY (visitor_id, stage_id),
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE,
  FOREIGN KEY (stage_id) REFERENCES verification_stages(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_verifications_visitor_status ON verifications(visitor_id, status);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_ref TEXT NOT NULL UNIQUE,
  visitor_id TEXT NOT NULL,
  plan_id INTEGER,
  provider TEXT NOT NULL DEFAULT 'razorpay',
  provider_order_id TEXT UNIQUE,
  provider_payment_id TEXT,
  amount_paise INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  reference TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
  key_code TEXT,
  review_note TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_visitor_status ON payments(visitor_id, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status, id DESC);

CREATE TABLE IF NOT EXISTS payment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER,
  event_type TEXT NOT NULL,
  provider_event_id TEXT UNIQUE,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'processed',
  created_at TEXT NOT NULL,
  FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_payment_events_payment ON payment_events(payment_id, id DESC);

CREATE TABLE IF NOT EXISTS keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('free', 'paid')),
  plan_id INTEGER,
  visitor_id TEXT NOT NULL,
  payment_id INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked', 'suspended')),
  source TEXT NOT NULL DEFAULT 'gateway',
  device_id TEXT,
  device_resets INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  last_verified_at TEXT,
  revoked_at TEXT,
  revoke_reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE SET NULL,
  FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_keys_kind_status ON keys(kind, status, id DESC);
CREATE INDEX IF NOT EXISTS idx_keys_visitor_kind ON keys(visitor_id, kind, status);
CREATE INDEX IF NOT EXISTS idx_keys_expires ON keys(expires_at);

CREATE TABLE IF NOT EXISTS telegram_users (
  telegram_user_id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  username TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS telegram_sessions (
  visitor_id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  telegram_user_id TEXT NOT NULL,
  linked_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tg_sessions_chat ON telegram_sessions(chat_id, linked_at DESC);

CREATE TABLE IF NOT EXISTS telegram_link_tokens (
  token_hash TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tg_link_expires ON telegram_link_tokens(expires_at);

CREATE TABLE IF NOT EXISTS telegram_updates (
  update_id INTEGER PRIMARY KEY,
  chat_id TEXT NOT NULL,
  command TEXT NOT NULL DEFAULT '',
  processed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  target TEXT NOT NULL,
  dedupe_key TEXT UNIQUE,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  details_json TEXT NOT NULL DEFAULT '{}',
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action, id DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL,
  window INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window)
);

-- Default settings (idempotent)
INSERT OR IGNORE INTO settings(key, value, updated_at) VALUES
('app_name', 'Ethereal Key Gateway', '2026-12-05T00:00:00.000Z'),
('support_url', '', '2026-12-05T00:00:00.000Z'),
('telegram_url', '', '2026-12-05T00:00:00.000Z'),
('website_url', '', '2026-12-05T00:00:00.000Z'),
('footer_text', 'ETHEREAL // ACCESS GATEWAY V5', '2026-12-05T00:00:00.000Z'),
('theme_accent', '#6ee7b7', '2026-12-05T00:00:00.000Z'),
('maintenance_mode', '0', '2026-12-05T00:00:00.000Z'),
('free_enabled', '1', '2026-12-05T00:00:00.000Z'),
('free_expiry_minutes', '1440', '2026-12-05T00:00:00.000Z'),
('free_cooldown_minutes', '0', '2026-12-05T00:00:00.000Z'),
('free_max_active', '1', '2026-12-05T00:00:00.000Z'),
('paid_enabled', '1', '2026-12-05T00:00:00.000Z'),
('payment_mode', 'both', '2026-12-05T00:00:00.000Z'),
('upi_id', '', '2026-12-05T00:00:00.000Z'),
('hwid_lock_enabled', '1', '2026-12-05T00:00:00.000Z'),
('max_device_resets', '2', '2026-12-05T00:00:00.000Z'),
('telegram_notify_admin', '1', '2026-12-05T00:00:00.000Z'),
('telegram_notify_expiry', '1', '2026-12-05T00:00:00.000Z'),
('verification_session_ttl_minutes', '30', '2026-12-05T00:00:00.000Z');

-- Default plans (idempotent)
INSERT OR IGNORE INTO plans(slug, name, kind, description, benefits_json, price_paise, currency, duration_minutes, max_devices, active, sort_order, created_at, updated_at) VALUES
('free-standard', 'Free Access Pass', 'free', 'Complete all verification stages to unlock a temporary key.', '["Instant automatic issuance","Standard verification stages","Telegram delivery supported"]', 0, 'INR', 1440, 1, 1, 1, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
('pro-30d', 'Pro 30-Day Pass', 'paid', 'Skip verification stages with instant 30-day premium access.', '["Zero verification stages","30 days validity","Priority device reset","Telegram delivery"]', 9900, 'INR', 43200, 1, 1, 2, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
('elite-lifetime', 'Elite Lifetime Pass', 'paid', 'Permanent access key with no expiration date.', '["Zero verification stages","Lifetime validity","Multi-reset support","Priority support"]', 29900, 'INR', 0, 2, 1, 3, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z');

-- Default generic provider templates (idempotent)
INSERT OR IGNORE INTO provider_configs(name, category, adapter_type, base_url, api_endpoint, http_method, auth_header, secret_env_key, response_path, success_value, timeout_ms, metadata_json, active, created_at, updated_at) VALUES
('Signed Callback Provider', 'callback_provider', 'callback', '', '', 'POST', 'X-Gateway-Secret', 'VERIFICATION_CALLBACK_SECRET', 'status', 'completed', 5000, '{"notes":"Generic signed webhook/callback provider"}', 1, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
('Custom HTTP Status API', 'api_provider', 'api', '', '', 'GET', 'Authorization', 'PROVIDER_API_KEY', 'verified', 'true', 5000, '{"notes":"Configurable server-to-server JSON verification endpoint"}', 1, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z'),
('Custom Redirect / Timed Task', 'url_shortener', 'custom', '', '', 'GET', '', '', '', '', 5000, '{"notes":"For URL shorteners or social links without a verification API; uses explicit timed/manual mode"}', 1, '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z');
