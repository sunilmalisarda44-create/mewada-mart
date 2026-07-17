# Mewada Mart — PRD

## Original Problem Statement (this session)
> Build the complete backend and connect every existing screen with a real database.
> Implement real authentication (signup, login, mobile OTP, email verification, forgot password, secure session management).
> Create real DB tables: users, sellers, products, categories, cart, wishlist, orders, order items, addresses, payments, coins, reviews, notifications.
> Replace all demo data with live DB data. Make every button functional. Wire wishlist, cart, search, filters, PDP, checkout, online payments (no COD), tracking, returns/refunds, coins.
> Do not create any new UI screens until existing features are fully functional. Production-ready, secure, scalable, works on Android/iOS/Web.

## User choices (locked)
- Payments: **mock** (keep). Swap-ready hook for real Razorpay later.
- SMS OTP: **mock** (code `123456` for any phone).
- Email: **mock** (returns `mock_link` inline; logs to backend).
- New minimal screens allowed: forgot-password, reset-password, verify-email, addresses, notifications.
- Priority order: Auth → Addresses → Payments → Notifications.

## Architecture
- **Backend**: FastAPI (Python), Motor async MongoDB, bcrypt + pyjwt HS256, single `server.py`.
- **Frontend**: Expo SDK 54 + expo-router (React Native + react-native-web), TypeScript.
- **DB**: MongoDB `mewada_mart`. Collections:
  - `users` (customers + sellers + admin — role field; sellers also carry kyc/store fields)
  - `categories`, `products` (products carry `seller_id`)
  - `carts`, `wishlists` (one doc per user)
  - `orders` (items embedded; each item has `product_id`, `seller_id`, price snapshot, `line_total`) — serves as our "order items" model
  - `payment_intents` (Razorpay mock)
  - `returns`, `reviews`
  - `coins` (balance + txn ledger)
  - `otps` (mock SMS OTPs)
  - `addresses` (multi-address per user; single default enforced)
  - `notifications` (one doc per event, per user)
- **Auth**: JWT bearer via `Authorization: Bearer <token>`. Client stores in expo-secure-store (native) / localStorage (web). Brute-force lockout after 5 failed logins (15 min).
- **Preview URL**: `https://358f5fb3-53b9-4771-bc37-de3e89d7b3a6.preview.emergentagent.com/`

## Personas
- **Customer**: browses/searches products, wishlist, cart, checkout with mock Razorpay, tracks orders, files returns, uses Mewada Coins.
- **Seller**: registers with mock Aadhaar/PAN → auto-approved; adds/edits products; sees dashboard sales; updates order status; issues tracking numbers.
- **Admin**: dashboard, KYC decisions, all orders, return decisions/pickup/refund.

## What has been implemented (dates)

### 2026-01-17 — Session 1 (restore)
- Restored full backup from `mewada_backup.tar.gz` into `/app` (excluding `.git`, `.emergent`).
- Fixed Expo web preview blank screen (added css to `public/index.html` so `#root` fills viewport).
- Added `reportlab==5.0.0` to `requirements.txt` (was missing → invoice endpoint crashed on import).
- Repointed `frontend/.env` `EXPO_PUBLIC_BACKEND_URL` to current pod preview URL.
- Configured supervisor-driven expo start on port 3000 with `CI=1` (avoids inotify ENOSPC in container).

### 2026-01-17 — Session 2 (auth completeness + addresses + notifications)
- **Auth hardening**:
  - Brute-force lockout: 5 failed attempts → 15-min lockout (HTTP 423).
  - Login clears `failed_login_attempts` + records `last_login_at` on success.
  - `UserOut` exposes `email_verified` + `phone`.
- **Email verification (mock)**:
  - Register now issues `email_verify_token` + 24h expiry, sends mock email (logged, link returned in mock).
  - Endpoints: `POST /api/auth/verify-email`, `POST /api/auth/verify-email/resend`.
  - Seeded demo users are pre-verified. Backfill script ran once for pre-existing users.
- **Forgot / Reset password**:
  - `POST /api/auth/forgot-password` (returns 200 to prevent enumeration; returns `mock_link` for dev).
  - `POST /api/auth/reset-password` accepts `{token, new_password}`; 1-hour token; also clears lockout counters.
- **Logout**: `POST /api/auth/logout` (stateless JWT — client drops token; endpoint returns ok for symmetry).
- **Welcome bonus**: New customers auto-granted 100 Mewada Coins on register.
- **Addresses**: full CRUD (`GET/POST/PUT/DELETE /api/addresses`). Single-default invariant enforced.
- **Notifications**:
  - `GET /api/notifications` (with `unread_only`), `POST /:id/read`, `POST /read-all`.
  - Server-side hooks push notifications on:
    - Order placed → customer + all sellers involved
    - Order status change → customer (tracking # in shipped message)
    - Return decision (approved/rejected) → customer
    - Return pickup complete → customer
    - Refund issued → customer (includes `REFUND-MOCK-...` txn id)
    - Registration + email verification → customer
- **Frontend new screens**:
  - `(auth)/forgot-password.tsx`, `(auth)/reset-password.tsx`, `(auth)/verify-email.tsx`
  - `(customer)/addresses.tsx`, `(customer)/notifications.tsx`
  - `Login` screen now shows a **"Forgot password?"** link.
  - `Profile` screen shows **unverified-email banner**, wired **Addresses** + **Notifications** items (with unread badge).
  - `NavGate` allows authenticated users to visit `(auth)/verify-email|reset-password|forgot-password` without being redirected home.

## Testing status
- **Backend regression (iteration_2.json)**: 24/24 new tests pass. 30/31 legacy tests pass; the 1 legacy fail was a stale test that expected returns to be allowed on shipped orders — actual business rule is tighter (delivered-only), so this is correct.
- **Visual smoke**: welcome loads → customer login → home renders live 6 products + 5 categories from Mongo → tabs functional. Screenshot confirmed.

## Backlog / not implemented (deferred)
- **Real payment gateway** (Razorpay or Stripe) — currently mock (`mock_sig_` signature accepted).
- **Real SMS OTP** — currently code `123456` for any phone.
- **Real email** — currently `mock_link` returned in response; swap `mock_send_email(...)` with Resend/SendGrid client.
- **Push notifications (device)** — DB notifications exist; expo-notifications wiring TBD.
- **Product image upload** — currently URL fields; direct upload deferred.
- **Coupons / promo codes** — schema not modeled.
- **In-app chat between buyer and seller** — deferred.
- **P2 UI polish** — profile edit, address selector inside checkout.

## Next Action Items
1. Live user-side manual QA on the 3 auth flows (email verify, forgot, brute-force banner) via mock links.
2. When user is ready with real credentials, wire Razorpay + Resend/Twilio (integration_playbook_expert_v2).
3. Address selector inside the checkout flow (currently checkout takes free-text address).
