# Migrating from V4 to V5

V5 introduces normalized tables (`admins`, `admin_sessions`, `plans`, `verification_stages`, `verification_sessions`, `payment_events`, `audit_logs`, `notifications`) and runs on a separate D1 database (`ethereal-key-gateway-v5`) by default.

## Safe Migration Steps

1. Export your V4 D1 database:
   ```bash
   npx wrangler d1 export ethereal-key-gateway-v4 --remote --output=v4_export.sql
   ```
2. Create and initialize the new V5 D1 database:
   ```bash
   npx wrangler d1 create ethereal-key-gateway-v5
   npm run db:migrate
   ```
3. Review `scripts/migrate_v4_to_v5.sql` for the column mappings between V4 (`v4_visitors`, `v4_keys`, `v4_payments`, `v4_steps`, `v4_telegram_sessions`) and V5 tables.
4. Keep V4 deployed until you verify `/health`, `/free`, `/paid`, `/admin`, and `/telegram/webhook` on V5.
