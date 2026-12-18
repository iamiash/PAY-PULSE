# PAY-PULSE CRUD QA Matrix — Phase 7

Date: 2026-12-17 · Build: main @67e5db2 · Stack: docker compose (PostgreSQL 16)
Tester marks ✅ / ❌ + notes. Screenshots land in `docs/screenshots/`.

## A. Auth & real e-mail flows
| # | Action | Expected | Result | Screenshot |
|---|--------|----------|--------|------------|
| A1 | Register new user | Success modal: User ID + "6-digit verification code" note + **Enter 6-Digit Verification Code** button | | 01-register-modal.png |
| A2 | Admin → System Health → Outbox | Welcome e-mail present with big 6-digit code + User ID | | 02-outbox-welcome.png |
| A3 | Click A1 button → enter code | "E-mail verified. Welcome aboard!" | | 03-verify-code.png |
| A4 | Wrong code (e.g. 000000) | "Invalid Code or Link" error, no crash | | |
| A5 | Login with User ID, logout | Session works; navbar shows avatar | | |
| A6 | Forgot password → unknown address | Toast error: "No account found with that e-mail address." (stays on step 1) | | 04-forgot-unknown.png |
| A7 | Forgot password → real address | Toast: "Reset link sent. It expires in 3 minutes." + step 2 | | 05-forgot-sent.png |
| A8 | Open reset link from outbox (≤3 min) → new password | Password updated; login with new password; old password rejected | | |
| A9 | Resend code on verify page | Toast "code and link have been sent"; new code in outbox | | |

## B. User modules (member account)
| # | Action | Expected | Result | Screenshot |
|---|--------|----------|--------|------------|
| B1 | Dashboard load | Real derived data: monthly total, category bars, 6-month projection, activity feed — no fake numbers | | 06-dashboard.png |
| B2 | Subscriptions: Create (link wallet) | Appears in list instantly (realtime) | | 07-subscriptions.png |
| B3 | Subscriptions: Read + search/filter | Filter works, detail modal opens | | |
| B4 | Subscriptions: Update (amount/date) | Change persists after reload | | |
| B5 | Subscriptions: Delete | Removed; counters update | | |
| B6 | Categories: Create/Update/Delete | CRUD works; delete blocked with clear message if in use | | |
| B7 | Budgets: Create/Update/Delete | Progress bar renders; threshold alert path OK | | 08-budgets.png |
| B8 | Wallet: add bank + card + mobile, delete one | All three types save (encrypted), delete works | | 09-wallet.png |
| B9 | Renewals page | Upcoming renewals from real subscriptions | | |
| B10 | Reports: generate PDF | PDF downloads/opens (at least Full Summary) | | 10-reports.png |
| B11 | Analytics page | Loads real data, no blank/dead cards | | |
| B12 | SmartSavings page | Renders with real inputs | | |
| B13 | Profile: update display name + sessions list | Persists; sessions listed; "logout other sessions" works | | |
| B14 | Notification bell | Register/verify/password events show as **per-user** notifications | | |
| B15 | Admin broadcast → member bell | Targeted notification appears for the member only | | |

## C. Admin suite (admin@paypulse.app)
| # | Action | Expected | Result | Screenshot |
|---|--------|----------|--------|------------|
| C1 | Admin login → Admin Dashboard | KPIs render from real data | | 11-admin-dashboard.png |
| C2 | Users: list + detail modal | User from A1 visible with status | | 12-admin-users.png |
| C3 | Admin Subscriptions: view/update global records | Changes persist | | |
| C4 | Admin Categories: Create/Update/Delete | Full CRUD | | |
| C5 | Broadcasts: compose + send | Delivers to chosen audience; appears in member bell (B14/B15) | | 13-admin-broadcast.png |
| C6 | System Settings: edit one value + save | Persists across reload | | |
| C7 | Audit log | Entries exist for register/verify/reset/broadcast actions | | |
| C8 | System Health → Outbox | Emails from A2/A7 listed; readable | | |

## D. Polish pass (Phase 7 regression)
| # | Check | Expected | Result |
|---|-------|----------|--------|
| D1 | Every modal | Centered, **no blurry backdrop** between window and popup | |
| D2 | Login page | Single amber accent only | |
| D3 | Contrast sweep | No dim/slate unreadable text spotted | |
| D4 | Responsive spot-check (subscriptions + dashboard at ~768px) | No overflow/breakage | |