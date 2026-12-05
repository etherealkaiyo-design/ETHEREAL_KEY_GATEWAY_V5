-- V4 to V5 Data Migration Script (Run only AFTER exporting V4 data and creating V5 schema)
-- Usage: Export V4 tables with `wrangler d1 export` and adapt/import into V5 D1 database.
-- Note: V5 uses a fresh D1 database (`ethereal-key-gateway-v5`) by default so V4 production is never overwritten.

-- 1. Migrate visitors
-- INSERT OR IGNORE INTO visitors(id, created_at, last_seen_at)
-- SELECT id, created, created FROM v4_visitors;

-- 2. Migrate keys (preserving EK-, EKF-, and EKP- codes and HWID bindings)
-- INSERT OR IGNORE INTO keys(code, kind, visitor_id, status, source, device_id, device_resets, expires_at, last_verified_at, revoked_at, note, created_at)
-- SELECT code, kind, COALESCE(visitor, 'v4-migrated'), status, 'v4_migration', device_id, COALESCE(device_resets, 0), expires, last_verified_at, revoked_at, COALESCE(note, ''), created FROM v4_keys;

-- 3. Migrate payments (mapping V4 'approved' -> V5 'paid')
-- INSERT OR IGNORE INTO payments(order_ref, visitor_id, provider, provider_order_id, provider_payment_id, amount_paise, currency, reference, status, key_code, review_note, created_at, updated_at)
-- SELECT 'V4-' || id, visitor, COALESCE(provider, 'manual_upi'), order_id, payment_id, amount, 'INR', reference,
--        CASE status WHEN 'approved' THEN 'paid' ELSE status END,
--        key_code, COALESCE(review_note, ''), created, COALESCE(updated_at, created)
-- FROM v4_payments;

-- 4. Migrate verification stages
-- INSERT OR IGNORE INTO verification_stages(title, destination_url, provider_type, verification_mode, wait_seconds, sort_order, active, created_at, updated_at)
-- SELECT title, url, 'custom', 'timed', COALESCE(wait_seconds, 5), position, active, datetime('now'), datetime('now')
-- FROM v4_steps;

-- 5. Migrate Telegram sessions
-- INSERT OR IGNORE INTO telegram_sessions(visitor_id, chat_id, telegram_user_id, linked_at, updated_at)
-- SELECT visitor, chat_id, telegram_user_id, linked_at, linked_at FROM v4_telegram_sessions;
