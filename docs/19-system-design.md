# 19. System Design & Component Data Flow

### Step-by-Step Data Flow
1. **Request Dispatch & Interception**: The React frontend dispatches HTTP API calls via `client.ts`. The Axios interceptor automatically attaches the `Authorization: Bearer <JWT>` token header and logs request metrics to the DevTools console.
2. **Dependency Injection & Routing**: FastAPI mounts the `/api/v1` routers in `main.py`; middleware enforces CORS/host policy and `deps.py` resolves the bearer JWT, then `get_current_user` checks the session row (revocation, expiry), account status, and the e-mail-verification gate before the endpoint runs.
3. **Business Logic & Cryptography**:
   * For **Wallet operations**, `security.py` encrypts sensitive card/bank data using AES Fernet before persisting via SQLAlchemy ORM models (SQLite in development, PostgreSQL 16 in production and CI).
   * For **Subscriptions**, `subscriptions.py` updates plan records, calculates active tenure duration, and checks renewal date thresholds.
   * For **PDF Reports**, `pdf_service.py` queries the database, formats structured tables using ReportLab, and streams a binary blob back to the client.
4. **Response & UI Updates**: The frontend receives standardized response codes (`200 OK`, `201 Created`, etc.). Success or error status messages trigger 5–7 second floating toast notifications via `ToastContext.tsx`.
### Authentication & session model
Access tokens are short-lived JWTs carrying the session id (`sid`); refresh tokens rotate on `/auth/refresh`. Every protected request resolves the token to a live `RefreshSession` row — revoked, expired, or force-logged-out sessions fail immediately regardless of JWT validity. Account status (banned/suspended/deactivated), failed-login lockout, maintenance mode, and the `auth.require_email_verification` gate are all enforced in the same dependency. Roles are `USER` / `ADMIN` / `SUPER_ADMIN`; admin endpoints additionally guard the actor/target pair on reads and writes.

### Realtime
Mutations publish domain events (`subscription.*`, `notification.*`, `settings.changed`, …) over `/api/v1/ws`; the React client refreshes affected views and retains a polling fallback for notifications. The WebSocket authenticates with the HttpOnly refresh-session cookie and never accepts a bearer token in the URL. The cookie path covers the versioned API so it is sent on the socket handshake. Pending/unverified, revoked, expired, and disabled accounts are rejected.

**Deployment topology constraint:** APScheduler and WebSocket connection fan-out are process-local. Until a shared scheduler lease/job worker and event broker are added, deploy exactly one API process/replica; adding workers or replicas can duplicate scheduled jobs and split live event delivery. The Docker image therefore starts one Uvicorn worker. Horizontal scaling requires a separate tested architecture change.

### Persistence
SQLAlchemy ORM with Alembic migrations. SQLite is used for development and a required CI suite. PostgreSQL 16 is used for production and a required CI migration-upgrade and pytest suite.

### CI (GitHub Actions — `.github/workflows/ci.yml`)
On every push to `main` and every pull request: **Backend** — Ruff, MyPy, pytest on SQLite, Alembic upgrade on PostgreSQL, and pytest on PostgreSQL are hard gates. **Frontend** — lint, Vitest, `tsc --noEmit`, and production build are hard gates.

### Docker (`docker-compose.yml`)
Three services: `db` (postgres:16-alpine with healthcheck), `backend` (builds `backend/Dockerfile`, runs `alembic upgrade head` then uvicorn on :8000, `DATABASE_URL` pointed at `db`), `frontend` (builds `frontend/Dockerfile`, Vite dev server on :3000 proxying `/api` to the backend container). `docker compose up --build` brings the whole stack up.

### Testing
38 backend tests (auth & verification, subscriptions/wallet, admin guards, e-mail flows incl. enumeration parity and outbox redaction) and 5 frontend tests; suite commands are documented in the repository README.
