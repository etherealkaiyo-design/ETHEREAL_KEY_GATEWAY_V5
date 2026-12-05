# ETHEREAL KEY GATEWAY V5 — ELITE ULTIMATE

A modular, production-oriented **FREE & PAID** license/key distribution gateway for **Cloudflare Workers + D1**, built for easy management from **Android Termux + GitHub**.

## Highlights

- **Complete Public Website**: Responsive Home (`/`), dedicated FREE Verification (`/free`), multi-plan PAID Store (`/paid`), and Key Display (`/key/:code`).
- **Universal Verification Engine**: Provider-adapter architecture (`src/providers/`) supporting signed callbacks (`callback`), configurable server-to-server status APIs (`api`), timed confirmation (`timed`), and admin manual verification (`manual`), with sequential stage locking, session nonces, and replay protection.
- **Separate FREE & PAID Key Systems**: `EKF-...` (FREE) and `EKP-...` (PAID) keys with atomic concurrent-safe issuance, cooldowns, expiry/lifetime, revocation, safe restoration, and optional HWID binding.
- **Payment Adapters**: Modular `src/payments/` with Razorpay checkout, webhook verification, server-side interrupted order recovery (`/paid/verify-order`), and manual UPI approvals.
- **Complete Telegram Bot**: `/start`, `/help`, `/getkey`, `/mykey`, `/status`, `/plans`, `/support`, `/resetkey`, plus admin commands and inline payment approvals—with `update_id` deduplication and isolated error handling so Telegram outages never block key issuance.
- **Admin Control Center (`/admin`)**: PBKDF2-SHA256 password hashing, database-backed sessions (`admin_sessions`), CSRF protection, Overview stats, Stage Builder with live config testing, Plans & Orders, Key Management + CSV export, Telegram connection test, General settings, and Audit Logs.

## Quick Start (Termux / Local / GitHub)

```bash
cd ETHEREAL_KEY_GATEWAY_V5
npm install
npm test
```

See:
- [`docs/DEPLOY.md`](docs/DEPLOY.md) — Cloudflare Workers, D1, secrets, and webhook setup
- [`docs/PROVIDERS.md`](docs/PROVIDERS.md) — Universal verification provider setup (URL shorteners, callbacks, custom APIs)
- [`docs/V4_MIGRATION.md`](docs/V4_MIGRATION.md) — Migrating data from V4 to V5 safely
