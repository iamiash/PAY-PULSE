# PAY-PULSE — Advanced Subscription Management Intelligence

PAY-PULSE — Advanced Subscription Management Intelligence — is a full-stack
application: users track recurring services, budgets, and payment instruments on
a realtime dashboard, and administrators operate the whole tenant from a
role-gated operations suite. The backend is FastAPI (Python) with SQLAlchemy and
Pydantic v2; the frontend is React 18 + TypeScript on Vite with a Tailwind-based
dark glass design system.

## Contents

- [Architecture](#architecture)
- [Security](#security)
- [REST API](#rest-api)
- [Validation](#validation)
- [Quickstart](#quickstart)
- [Environment variables](#environment-variables)
- [Testing](#testing)
- [Documentation index](#documentation-index)
- [License](#license)

## Architecture

```
PAY-PULSE/
├── backend/
│   ├── app/
│   │   ├── api/           # FastAPI routers (v1), dependency guards
│   │   ├── core/          # config, JWT/security helpers, rate limiter, events
│   │   ├── db/            # models, schemas (Pydantic), migrations (Alembic)
│   │   ├── services/      # auth, e-mail, analytics, budgets, audit, scheduler
│   │   └── main.py        # app factory, middleware, router mounting
│   ├── tests/             # pytest suite (SQLite by default, PostgreSQL optional)
│   ├── scripts/           # generate_keys.py, ensure_super_admin.py
│   └── requirements.txt / requirements-dev.txt
├── frontend/
│   └── src/
│       ├── pages/         # routed views (dashboard, analytics, admin, settings)
│       ├── components/    # UI, modals, sidebars, subscription widgets
│       ├── api/           # typed axios client, per-domain API modules
│       ├── context/       # auth session, toasts, websocket refresh
│       └── styles/        # design-system CSS (glass, buttons, inputs)
├── docs/                  # 22 design & requirements documents (see index below)
└── .github/workflows/     # CI: backend lint/type/test + frontend lint/test/build
```

Data flow is synchronous REST plus a WebSocket channel: mutations publish
domain events (`subscription.deleted`, `settings.changed`, …) that push live
refreshes to open dashboards. Reports render server-side (PDF via ReportLab,
spreadsheets via openpyxl). E-mail goes out over real SMTP when configured;
with `SMTP_HOST` empty, messages are captured to `backend/static/outbox/` for
local inspection (see Security for how they are redacted).

Databases: SQLite out of the box, PostgreSQL 16 for production and CI (the
workflow runs the suite against both).

## Security

The controls below are enforced in code and covered by the test suite:

- **Passwords** are hashed with bcrypt. Registration, password reset, and
  admin-forced resets all reject passwords longer than 72 bytes (bcrypt's
  input limit) in addition to strength rules — a longer password must never
  silently verify against a truncated hash.
- **E-mail verification is enforced**, not decorative. The platform setting
  `auth.require_email_verification` (default on) blocks login in
  `ensure_status_allows_login` and blocks every protected route in the token
  loader; unverified users cannot obtain usable access. Administrators are
  exempt so operations are never locked out.
- **Sessions are server-side.** Access tokens are short-lived JWTs held in
  browser memory; refresh tokens are set only in an HttpOnly cookie. Protected
  requests are checked against a revocable refresh-session row; logout revokes
  the session on the server, and admin actions can force-revoke all of a
  user's sessions.
- **Role-based access with peer protection.** Roles are `USER`, `ADMIN`,
  `SUPER_ADMIN`. Admin endpoints guard the actor/target relationship: nobody
  acts on themselves, only super-admins act on other super-admins or on
  administrators — and the rule applies to reads (detail, sessions,
  drill-downs) as well as writes.
- **No account enumeration.** `POST /auth/forgot-password` returns an
  identical generic response for known and unknown addresses (same status,
  same message), so it cannot be used as an account-existence oracle.
- **Outbox redaction.** Captured e-mails store metadata only (recipient,
  subject, timestamp, template name); the rendered body is withheld because
  reset links, verification codes and temporary passwords must never sit on
  disk as an alternate secret store. Full bodies are delivered over SMTP only.
- **Rate limiting** on sensitive endpoints (login, register, forgot/reset
  password, verification sends) via a FastAPI dependency-based limiter.
- **Account protection**: failed-login lockout with a timed unlock,
  suspended/banned/deactivated states checked on every request, and
  maintenance mode that blocks non-admins.
- **Wallet secrets** (card numbers, CVCs, account numbers) are encrypted
  server-side with AES Fernet; API responses expose masked values only.
- **Account deletion** is a verified soft delete: current password plus an
  explicit typed confirmation, after which the address is erased and the
  account is excluded from login and queries.
- **Input handling** is Pydantic-first: typed request bodies, length bounds,
  enum validation, date logic, and an error envelope that never leaks
  internals (stable `error.code` + `request_id`).

## REST API

Application HTTP operations are served under `/api/v1`. The current generated
OpenAPI schema contains **150 HTTP operations across 126 paths**; this count
excludes the realtime WebSocket channel and schema-hidden helpers. Generate the
count from the running app with `python scripts/count_api_operations.py`.
Interactive OpenAPI docs are at `/docs` (Swagger) and `/redoc`.

| Group | Prefix | Highlights |
| --- | --- | --- |
| Auth | `/auth` | register (e-mail code verification), login (user id or e-mail), admin login, refresh, logout, forgot/reset password, change password, MFA |
| Users | `/users` | profile read/update, password/e-mail change, avatar, account summary, verified credential deletion |
| Subscriptions | `/subscriptions` | CRUD, status transitions, trash/restore, payment-source rebinding, search, PDF export variants |
| Wallet | `/wallet` | encrypted cards/banks/mobile channels, reveal-on-demand, masked listing |
| Budgets & analytics | `/budgets`, `/analytics`, `/reports` | per-category budgets, aggregates, spending charts, smart-savings opportunities |
| Notifications | `/notifications` | in-app feed, read state, preferences |
| Admin | `/admin` | user list/detail with full drill-downs (subscriptions, wallet, sessions, audit, security), status/password/session actions, broadcasts, categories, system health, settings, outbox, security & audit views |
| Public | `/public` | platform settings and category catalogue without auth |

Counting method: FastAPI route decorators across `backend/app/api` (the
number moves with real route changes; recompute with
`grep -rhoE '@[a-z_]+\.(get|post|patch|put|delete)' --include='*.py' app | wc -l`).

## Validation

- **Password fields** (`register`, `reset-password`, admin create/set
  password): minimum 8 characters, strength policy, confirmation match, and
  the 72-byte bcrypt cap described above. Login identifiers accept e-mail or
  public user id.
- **E-mail fields**: writable addresses are validated as e-mail and
  lower-cased; serialized user rows type the address as plain `str` because
  deleted accounts carry an erased value that must not break response
  models.
- **Subscriptions**: name bounds, cost ≥ 0, billing-cycle and status enums
  (serialized to backend casing), purchase/next-billing date relationships,
  category resolution (create may default; updates only touch the field when
  the caller supplied it — a status-only PATCH cannot reset price or dates).
- **Admin operations**: self-action blocked, cross-role guard as described,
  forced password changes flagged for next login, session revocation
  validated against live sessions.
- **Errors**: validation failures return HTTP 422 with field locations;
  domain failures use a single envelope (`error.code`, `error.message`,
  `request_id`).

## Quickstart

Backend (Python 3.11+):

```bash
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt -r requirements-dev.txt
python scripts/generate_keys.py                     # writes SECRET_KEY / ENCRYPTION_KEY
cp .env.example .env                                # then edit values
python -m uvicorn app.main:app --reload             # http://127.0.0.1:8000
```

Frontend (Node 22.12+; matches the Vitest runtime requirement):

```bash
cd frontend
npm ci
npm run dev                                         # http://localhost:3000, proxies /api -> :8000
```

The seed step creates the super-admin account from `SUPER_ADMIN_*` variables
on first boot; sign in through the admin login with those credentials.
For PostgreSQL, point `DATABASE_URL` at your instance and run
`alembic upgrade head` before starting the API.

### Docker Compose

```bash
docker compose up --build
```

starts PostgreSQL 16 (`db`), the API on `:8000` (migrations run on boot), and
the Vite dev server on `:3000` with `/api` proxied to the backend container.
Create `backend/.env` first — the compose file loads it for the API service.

## Environment variables

Set these in `backend/.env` (see `backend/.env.example` for the full list):

| Variable | Purpose |
| --- | --- |
| `SECRET_KEY` | JWT signing key — generate with `scripts/generate_keys.py` |
| `ENCRYPTION_KEY` | AES Fernet key for wallet secrets — same script |
| `DATABASE_URL` | `sqlite` default; `postgresql+psycopg://user:pass@localhost:5432/paypulse` for PostgreSQL |
| `TRUSTED_PROXY_CIDRS` | Comma-separated reverse-proxy IP/CIDR allowlist for forwarded client-IP headers; empty by default means forwarded headers are ignored. Keep Uvicorn proxy-header rewriting disabled so this application can validate the actual peer first. |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_NAME` | seeded super-admin |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | real e-mail delivery; empty `SMTP_HOST` → outbox capture |
| `SCHEDULER_ENABLED` | background jobs (renewal reminders, notification engine) |

## Testing

- **Backend — 45 tests** across five files, covering auth & verification,
  subscription/wallet flows, admin operations/guards, e-mail flows, and trusted-proxy IP handling
  including enumeration parity and outbox redaction. Run with
  `python -m pytest` inside `backend/` (SQLite, no external services). CI
  requires an Alembic upgrade and the full suite against PostgreSQL 16.
- **Frontend — 5 tests** (Vitest, formatters/utilities). Run with
  `npm test` inside `frontend/`.
- **CI** (GitHub Actions, every push/PR): backend Ruff, MyPy, SQLite pytest,
  PostgreSQL Alembic upgrade, and PostgreSQL pytest are required gates. Frontend
  lint, tests, typecheck, and production build are also required.

## Documentation index

Design and requirements documents live in [`docs/`](./docs/00-index.md):

- Product: [PRD](./docs/08-prd.md) · [User journey](./docs/10-user-journey.md) · [User stories](./docs/11-user-stories.md) · [Acceptance criteria](./docs/12-acceptance-criteria.md)
- Specifications: [SRS](./docs/17-srs.md) · [Functional requirements](./docs/13-functional-requirements.md) · [Non-functional requirements](./docs/14-non-functional-requirements.md)
- Technical design: [System design](./docs/19-system-design.md) · [TDD](./docs/20-tdd.md) · [ERD](./docs/18-erd.md) · [DFD](./docs/16-dfd.md) · [Use cases](./docs/15-use-cases.md)

## License

MIT — see `LICENSE`.
