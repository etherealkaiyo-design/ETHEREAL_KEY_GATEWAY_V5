# Deployment Guide — ETHEREAL KEY GATEWAY V5

> **V4 Safety:** V5 uses its own Worker (`ethereal-key-gateway-v5`) and its own D1 database (`ethereal-key-gateway-v5`) so V4 production is never overwritten.

## 1. Create D1 Database & Apply Schema

```bash
cd ETHEREAL_KEY_GATEWAY_V5
npm install
npx wrangler d1 create ethereal-key-gateway-v5
```

Copy the returned `database_id` into `wrangler.toml`, then apply migrations:

```bash
npm run db:migrate
```

## 2. Environment Variables & Secrets Reference

| Name | Type | Expected Value | Where Used |
| :--- | :--- | :--- | :--- |
| `APP_NAME` | Plain Var (`wrangler.toml`) | Brand/gateway display name | Website header, emails, Razorpay checkout |
| `COOKIE_SECURE` | Plain Var (`wrangler.toml`) | `"true"` in production (`"false"` on local HTTP) | `ekg_v5_visitor` & `ekg_v5_admin` cookies |
| `PUBLIC_BASE_URL` | Plain Var / Secret | `https://your-worker.workers.dev` | Telegram `/getkey` & callback URLs |
| `ADMIN_USER` | Plain Var / Secret | Bootstrap admin username (default `admin`) | First `/admin/login` bootstrap |
| `ADMIN_PASSWORD` | **Secret** | Long unique password (hashed with PBKDF2 on first login) | `/admin/login` |
| `SESSION_SECRET` | **Secret** | Random string >= 32 characters | HMAC signing of admin & visitor cookies |
| `TELEGRAM_BOT_TOKEN` | **Secret** | BotFather token (`123456:ABC...`) | Telegram Bot API & webhook |
| `TELEGRAM_WEBHOOK_SECRET` | **Secret** | Random secret string | `X-Telegram-Bot-Api-Secret-Token` validation |
| `TELEGRAM_ADMIN_IDS` | Plain Var / Secret | Comma-separated numeric Telegram user IDs | Admin bot commands & payment alerts |
| `VERIFICATION_CALLBACK_SECRET` | **Secret** | Random shared secret | `POST /api/v1/provider/verification-callback` |
| `PROVIDER_API_KEY` | **Secret** (optional) | API key for external `api` verification provider | `src/providers/api.js` |
| `RAZORPAY_KEY_ID` | **Secret** (optional) | Razorpay Key ID (`rzp_live_...` / `rzp_test_...`) | Razorpay Checkout & Orders API |
| `RAZORPAY_KEY_SECRET` | **Secret** (optional) | Razorpay Key Secret | Order creation, checkout signature, recovery |
| `RAZORPAY_WEBHOOK_SECRET` | **Secret** (optional) | Razorpay Webhook Secret | `POST /api/v1/payments/razorpay-webhook` |

Set secrets via Wrangler (from Termux or PC):

```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put TELEGRAM_ADMIN_IDS
npx wrangler secret put VERIFICATION_CALLBACK_SECRET
```

## 3. Deploy to Cloudflare Workers

```bash
npm run deploy
```

Or connect your GitHub repository in Cloudflare Dashboard → Workers & Pages → Build command: `npx wrangler deploy`.

## 4. Register Webhooks

- **Telegram Webhook:**
  `https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook?url=https://<WORKER_HOST>/telegram/webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>`
- **Razorpay Webhook:**
  URL: `https://<WORKER_HOST>/api/v1/payments/razorpay-webhook` · Event: `payment.captured` · Secret: `<RAZORPAY_WEBHOOK_SECRET>`

## 5. Backup & Recovery

```bash
npx wrangler d1 export ethereal-key-gateway-v5 --remote --output=v5-backup.sql
```
