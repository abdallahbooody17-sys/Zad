# Security Summary

During the pre-launch security and stability review of Zad Al-Muslim (زاد المسلم), the following security weaknesses were identified and remediated across the backend API, web push pipeline, and service worker:

1. **Cron Job Authentication Bypass (`server/app.ts`)**:
   - **Issue**: When `CRON_SECRET` was not set in the environment, `handleCronDailyReminders` and `handleCronIslamicReminders` trusted an unverified `x-vercel-cron` request header. Any external caller could spoof that header (including `?force=1` on daily reminders) to trigger mass push notification dispatches.
   - **Fix**: Removed trust in the bare `x-vercel-cron` header. Both cron endpoints now require either a timing-safe `Authorization: Bearer <CRON_SECRET>` match (when `CRON_SECRET` is configured) or an authenticated admin session verified via Bearer token or origin-checked admin cookie.

2. **Cross-User Push Subscription Tampering (`server/app.ts`)**:
   - **Issue**: `/api/push/unsubscribe` and `/api/push/preferences` allowed any unauthenticated caller or another logged-in member who knew a subscription `endpoint` to disable or alter notifications for an account-bound push subscription.
   - **Fix**: Added subscription owner lookup (`user_id` / `user_identifier`) on both routes before modifying records. Account-owned subscriptions now enforce `403 Forbidden` unless modified by the owning user or an admin, while preserving unauthenticated guest device subscriptions (`user_id === null`).

3. **Push Endpoint & Target URL Hardening (`server/push.ts`, `src/sw.ts`)**:
   - **Issue**: `isValidPushEndpoint` accepted any `https://` URL, allowing registration of loopback, link-local metadata, or private network endpoints. `sanitizeTargetUrl` and the service worker's `sanitizeNotificationUrl` accepted arbitrary external HTTP/HTTPS origins, risking open-redirect navigation on notification clicks.
   - **Fix**: `isValidPushEndpoint` now rejects embedded credentials and loopback/private/link-local hosts using `isDisallowedPrivateHost`. Both `sanitizeTargetUrl` and `sanitizeNotificationUrl` now restrict navigation strictly to same-origin or configured `APP_URL` relative paths, rejecting protocol-relative (`//`) and external origins.

4. **Brute-Force Rate Limiting & User Enumeration Optimization (`server/app.ts`)**:
   - **Issue**: Authentication endpoints (`/admin/setup`, `/admin/login`, `/member/register`, `/member/login`) lacked request rate limiting, and failed Supabase password logins triggered an expensive `auth.admin.listUsers({ perPage: 1000 })` enumeration scan.
   - **Fix**: Added a sliding-window per-IP rate limiter returning `429` after repeated attempts on admin setup/login and member register/login, and replaced the 1,000-user scan with indexed `profiles` lookups by `email` and `phone`.

---

## PoC Verification

All checks below were executed live against the running server (`http://127.0.0.1:3000`) and an isolated Express test router, with all temporary test records restored cleanly afterwards:

- **Spoofed Cron Header Rejected (`401`)**:
  - `GET /api/cron/daily-reminders` and `POST /api/cron/daily-reminders` with `x-vercel-cron: 1` returned `401`.
  - `GET /api/cron/islamic-reminders` and `POST /api/cron/islamic-reminders` with `x-vercel-cron: 1` returned `401`.
- **RBAC Enforcement on Admin Routes (`401`)**:
  - Authenticated member token calling `/api/admin/posts`, `/api/admin/users`, `/api/admin/quiz/questions`, and `/api/admin/push/overview` returned `401`.
- **Cross-User Push Subscription Ownership (`403`)**:
  - Member A registered `https://fcm.googleapis.com/fcm/send/qa-owned-...` (`201`).
  - Unauthenticated caller attempting `POST /api/push/preferences` on Member A's endpoint returned `403`.
  - Member B attempting `POST /api/push/unsubscribe` on Member A's endpoint returned `403`.
  - Member A unsubscribing their own endpoint returned `200`.
- **SSRF & Open-Redirect Input Validation**:
  - Private/non-HTTPS push endpoints (`https://127.0.0.1/push`, `https://169.254.169.254/latest/meta-data`, `http://fcm.googleapis.com/x`) returned `400` on `/api/push/subscribe`.
  - `sanitizeTargetUrl('https://evil.example/phish')` and `sanitizeTargetUrl('//evil.example')` resolved safely to `'/'`.
- **Avatar MIME Validation & CSRF Origin Check**:
  - Uploading `image/svg+xml` to `POST /api/user/avatar` returned `400`; valid PNG returned `200`.
  - Cross-origin `POST /api/auth/logout` with mismatched `Origin` returned `403`.
- **Quiz Answer Secrecy & Idempotency**:
  - `GET /api/quiz/daily` returned sanitized questions with `'correctIndex' in question === false`.
  - Duplicate submission to `POST /api/quiz/answer` for the same question returned `alreadyAnswered: true` and `pointsAwarded: 0`.
- **Auth Rate Limiter (`429`)**:
  - Repeated failed login bursts against `POST /api/admin/login` on an isolated test router returned `429` after exceeding the configured window threshold.
