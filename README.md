# PAY-PULSE — Smart Subscription Tracker & Management Platform

[![Backend](https://img.shields.io/badge/backend-FastAPI%202.0-009688?logo=fastapi&logoColor=white)](#tech-stack)
[![Frontend](https://img.shields.io/badge/frontend-React%2018%20%2B%20TypeScript-61dafb?logo=react&logoColor=white)](#tech-stack)
[![Database](https://img.shields.io/badge/database-SQLite%20%2B%20PostgreSQL%2016-003b57?logo=postgresql&logoColor=white)](#tech-stack)
[![Tests](https://img.shields.io/badge/backend%20tests-29%2F29%20passing-brightgreen)](#testing)
[![CI](https://github.com/iamiash/PAY-PULSE/actions/workflows/ci.yml/badge.svg)](https://github.com/iamiash/PAY-PULSE/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-blue)](#license)

PAY-PULSE is a full-stack, enterprise-grade web application designed to help users track, manage, and audit digital subscriptions, recurring billing cycles, and saved financial instruments in one unified dashboard — with realtime UI updates, per-category budgets, and a full admin operations suite.

---

## Table of Contents

- [Core System Capabilities](#core-system-capabilities)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Quickstart](#quickstart)
- [Environment Variables](#environment-variables)
- [Testing](#testing)
- [Documentation Index](#documentation-index)
- [Screenshots](#screenshots)
- [Contributing & Workflow](#contributing--workflow)
- [Roadmap](#roadmap)

---

## Core System Capabilities

1. **Subscription Lifecycle Management**: Log plan details, billing frequencies (Monthly/Yearly/Semi-Annual), auto-renewal states, active tenure month counters, next billing dates, and associated user email/phone contacts.

2. **Encrypted Financial Wallet**: Store Bank Accounts, Payment Cards (Visa, Mastercard, Amex, Nexus), and Mobile Banking channels (bKash, Nagad, Rocket) with server-side AES Fernet encryption on CVCs and account numbers.

3. **Dynamic Payment Association**: Directly map subscriptions to saved wallet accounts with inline modal creation (`+ Add New`) that preserves form state.

4. **Interactive Analytics & Universal Search**: Clickable dashboard metric cards for rapid list filtering, live auto-complete search with modal inspection, and an automated 7-day renewal notification engine.

5. **Advanced PDF Export Suite**: Export 4 customizable ReportLab PDF reports (Full Complete Summary, Specific Subscription History, Monthly Audit, and Advanced Date-Range Filtered Exports) with server-side filter enforcement.

6. **User Account Security**: Custom avatar uploads/deletions, profile menu popovers with sign-out confirmation modals, and strict Date of Birth (DOB) immutability after registration.

7. **Realtime UI (v2.0)**: WebSocket broadcast layer + `useRealtimeRefresh` hook — every data page (dashboard, subscriptions, wallet, budgets, analytics, admin views) reflects mutations instantly without manual reloads.

8. **Budgets Module (v2.0)**: Per-category spending limits with threshold alerts, progress tracking, and renewal-aware projections.

9. **Admin Operations Suite (v2.0)**: Live system settings editor with type-aware controls, category taxonomy CRUD with usage mapping, broadcast composer with audience targeting & scheduling, security audit tables, and user management with detail modals.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Python 3.11+, FastAPI, SQLAlchemy ORM, Pydantic v2, ReportLab (PDF), Cryptography (AES Fernet), Bcrypt, PyJWT |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Axios (with DevTools interceptors), React Router 7 |
| **Database** | SQLite (dev default) · PostgreSQL 16 via psycopg (production profile) |
| **Auth** | Stateless JWT Bearer tokens with protected React routes + admin-gated routes |
| **Realtime** | WebSocket broadcast (backend) + `useRealtimeRefresh` (frontend) |

---

## Project Structure

```
PAY-PULSE/
├── backend/
│   ├── app/
│   │   ├── api/            # 148 REST endpoints + WebSocket hub
│   │   ├── core/           # config, security, JWT, encryption
│   │   ├── db/             # models, session, migrations
│   │   ├── services/       # business logic (reports, budgets, broadcast, seed)
│   │   └── main.py
│   ├── alembic/            # DB migrations
│   ├── scripts/            # generate_keys.py, ensure_super_admin.py
│   ├── tests/              # pytest suite (29 tests)
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── api/            # axios clients per domain
│   │   ├── components/     # admin, wallet, subscriptions, modals, icons
│   │   ├── pages/          # 25+ routes incl. Budgets, AdminBroadcasts
│   │   ├── hooks/          # useRealtimeRefresh
│   │   └── context/        # Auth, Notifications, Toasts
│   ├── package.json
│   └── .env.example
├── docs/                   # 22 design & requirements documents
└── README.md
```

---

## Quickstart

### Prerequisites
- Python **3.11+**
- Node.js **18+** & npm
- Docker Desktop with Compose (optional — containerized full stack)

### 1. Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows
# source .venv/bin/activate     # macOS/Linux

python -m pip install -r requirements.txt

# generate fresh secrets + admin password candidates
python scripts/generate_keys.py
# → copy the printed values into backend/.env (see Environment Variables)

# create database + super admin
python scripts/ensure_super_admin.py

# run
uvicorn app.main:app --reload
```

Backend: `http://localhost:8000` · Interactive API docs: `http://localhost:8000/docs`

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

App: **http://localhost:3000**

Log in with the `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` from your `backend/.env` to reach the admin dashboard — or register a regular account for the member experience.

### 3. Docker (full stack)

```bash
docker compose up --build
```

- App: **http://localhost:3000** · API: **http://localhost:8000** (`/docs`)
- PostgreSQL 16 runs inside the stack; `DATABASE_URL` is set by the compose file
- First login: `admin@paypulse.app` / `ChangeMe!Admin2026` (dev defaults — override via env)
- Stop: `docker compose down` (add `-v` to also drop the database volume)

---

## Environment Variables

Secrets live **only** in local `.env` files (git-ignored). Templates are committed:

| File | Copy from | Key entries |
|---|---|---|
| `backend/.env` | `backend/.env.example` | `SECRET_KEY`, `ENCRYPTION_KEY` (from `generate_keys.py`), `DATABASE_URL` (SQLite default; `postgresql+psycopg://user:pass@localhost:5432/paypulse` for PostgreSQL), `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_NAME`, SMTP_* (leave `SMTP_HOST` empty in dev → emails render to `backend/static/outbox/*.html`) |
| `frontend/.env` | `frontend/.env.example` | `VITE_API_BASE_URL=/api/v1` |

> ⚠️ Never commit `.env`. The repo's `.gitignore` enforces this.

---

## Testing

```bash
# backend — 29 tests (auth, subscriptions, wallet, admin)
cd backend
python -m pytest

# frontend — type safety + production build
cd frontend
npm run typecheck
npm run build
```

---

## Documentation Index

Comprehensive system design, requirements, database schemas, and API specifications are in the [`/docs`](./docs/00-index.md) folder:

* **Product Requirements**: [PRD](./docs/08-prd.md) | [User Journey](./docs/10-user-journey.md) | [User Stories](./docs/11-user-stories.md) | [Acceptance Criteria](./docs/12-acceptance-criteria.md)
* **Software Specifications**: [SRS Summary](./docs/17-srs.md) | [Functional Requirements](./docs/13-functional-requirements.md) | [Non-Functional Requirements](./docs/14-non-functional-requirements.md)
* **Technical Design**: [System Architecture](./docs/19-system-design.md) | [TDD](./docs/20-tdd.md) | [ERD Diagram](./docs/18-erd.md) | [DFD Diagrams](./docs/16-dfd.md) | [Use Cases](./docs/15-use-cases.md)
* **Data & API Layer**: [Database Design](./docs/21-database-design.md) | [REST API Specs](./docs/22-api-design.md)

---

## Screenshots

| Dashboard | Subscriptions | Wallet |
|---|---|---|
| *(add screenshot)* | *(add screenshot)* | *(add screenshot)* |

| Admin Dashboard | Budgets | Broadcasts |
|---|---|---|
| *(add screenshot)* | *(add screenshot)* | *(add screenshot)* |

---

## Contributing & Workflow

This repo follows a standard issue-driven flow — no direct commits to `main`:

1. **Issue** — every change starts as a ticket (type: Feature / Bug / Task).
2. **Branch** — `feature/…`, `fix/…`, `docs/…`, `chore/…` off `main`.
3. **Commit** — Conventional Commits: `feat(scope): …`, `fix(scope): …`.
4. **Pull Request** — body links the issue (`Closes #N`), review the diff, squash-merge.
5. **Cleanup** — delete branch, board card auto-moves to Done.

---

## Roadmap

- [x] v2.0.0 — audit fixes, realtime refresh, budgets, admin broadcasts, system settings, category taxonomy
- [ ] v2.1.0 — email/SMS renewal reminders via SMTP, CSV import/export
- [ ] v2.2.0 — multi-currency support, shared family workspaces
- [ ] v3.0.0 — PostgreSQL deployment profile, GitHub Actions CI/CD, Docker compose stack

---

## License

MIT — see `LICENSE`.