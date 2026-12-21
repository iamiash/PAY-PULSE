# 22. REST API Design Specification

Base path: `/api/v1`. Interactive OpenAPI documentation is served at `/docs`
(Swagger UI) and `/redoc`. The generated schema currently exposes **150 HTTP operations across 126 paths**; this excludes schema-hidden helpers, health/root routes, and WebSocket connections. Regenerate the count with `python scripts/count_api_operations.py` when routes change.

## 1. Authentication (`/api/v1/auth`)

* `POST /register` — creates an account (`201`); password must pass strength
  rules and the 72-byte bcrypt cap; a 6-digit e-mail verification code is
  issued when `auth.require_email_verification` is on (the platform default).
* `POST /login` — accepts `identifier` (public user id or e-mail) + password;
  returns `200` with a short-lived `access_token` and user payload; the
  rotating refresh token is set only as an HttpOnly cookie.
  Unverified addresses are refused with `403 email_unverified`; unknown
  credentials return `401` without revealing which field failed.
* `POST /refresh` — exchanges a valid refresh token for a new access token;
  the server-side session row is checked for revocation and expiry first.
* `POST /logout` — revokes the current session server-side and force-closes
  its WebSocket channel (`200`).
* `POST /forgot-password` — **always `200` with an identical generic message**
  for known and unknown addresses (no account-enumeration oracle).
* `POST /reset-password` — consumes the single-use token from the e-mail;
  rejects reuse of the current password.
* `POST /verify-email`, `POST /resend-verification` — token/code based, no
  session required.
* MFA and password-strength helper endpoints complete the group.

Sensitive auth routes are protected by in-process rate limits (login,
register, forgot/reset, verification sends).

## 2. Users (`/api/v1/users`)

* `GET /me` — current profile (`UserOut`; e-mail typed as plain `str` so
  erased addresses on deleted accounts cannot break serialization).
* `PATCH /me` — partial profile update.
* Password/e-mail change, avatar upload (`POST /me/avatar`, multipart) and
  removal (`DELETE /me/avatar`), `GET /me/summary`.
* `DELETE /me` — verified soft delete: body requires `current_password` plus
  `confirmation: "DELETE"`; the address is erased and login is blocked.

## 3. Subscriptions (`/api/v1/subscriptions`)

* `GET /` (filters: status, cycle, search), `POST /` (`201`), `GET /{id}`,
  `PATCH /{id}`, `DELETE /{id}` (soft delete → Trash; restorable).
* `PATCH` applies **only the fields the client supplied** — a status-only
  update cannot reset price, dates, or category.
* Trash list/restore/purge, payment-source rebinding, PDF export variants
  (`/summary`, `/subscription/{id}`, `/monthly`, `/filtered`).

## 4. Wallet (`/api/v1/wallet`)

* Banks, cards, and mobile channels (bKash, Nagad, Rocket): list/create,
  masked reads, reveal-on-demand behind re-authentication, update/delete.
  Account numbers and CVCs are AES-Fernet encrypted server-side.

## 5. Budgets, analytics, notifications

* `/budgets` — CRUD per category with period limits.
* `/analytics` — aggregates, spending charts, smart-savings opportunities
  (`GET /reports/smart-savings` returns typed, data-driven tips).
* `/notifications` — feed, unread count, mark-read, preferences.

## 6. Admin (`/api/v1/admin`)

* User management: list, detail, status actions, forced password change,
  session list/revoke, per-user drill-downs (subscriptions, wallet,
  notifications, analytics, audit, security) and `POST /users/{id}/notify`.
  Every read and write enforces the actor/target guard: no self-actions; only
  super-admins manage administrators or other super-admins.
* Platform: dashboard metrics/charts/activity, categories CRUD + reorder,
  broadcasts with audience counts, system health, settings
  (`PATCH /settings` — security/e-mail/limit keys are super-admin only),
  outbox listing/reading (**super-admin only**; stored entries are
  metadata-only redactions), security events/metrics, audit logs + facets +
  PDF export.

## 7. Public (`/api/v1/public`)

* Platform settings and category catalogue without authentication.

## Status codes & errors

| Code | Meaning |
| --- | --- |
| 200 / 201 | Success / created |
| 400 | Domain rule violation (e.g. password reuse) |
| 401 | Missing/invalid credentials or revoked session |
| 403 | Authenticated but not permitted (role, verification, maintenance) |
| 404 | Resource not found |
| 409 | Conflict (e.g. duplicate e-mail) |
| 422 | Pydantic validation failure with field locations |
| 429 | Rate limit exceeded |
| 503 | Maintenance mode |

Errors share one envelope: `{ "error": { "code", "message", "request_id" } }`
— stable machine codes, human messages, and a correlation id; internals are
never leaked.
