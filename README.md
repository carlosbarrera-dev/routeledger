# RouteLedger

A full-stack passenger transit ticketing, lost-ticket rebooking, and idempotent voucher refund system built with **React, TypeScript, Django REST Framework, PostgreSQL, and Playwright**.

## Why I Built This

Passenger transit operations deal with high-stakes state transitions every day: concurrent seat bookings on the last available seat, lost-ticket rebookings across different fare tiers, partial voucher redemptions, and duplicate refund clicks caused by unstable connections.

**RouteLedger** models these workflows with production backend patterns—atomic database transactions, row-level locking, idempotency keys, integer-cent accounting, and immutable audit trails—paired with a typed React/TypeScript passenger and support-agent console.

## Core Engineering Highlights

- **Concurrency-Safe Seat Booking:** Uses PostgreSQL transactions and row-level locks (`SELECT ... FOR UPDATE`) to prevent double-booking when two requests target the same seat simultaneously.
- **Idempotent Voucher Refunds:** Cancellation endpoints require an `Idempotency-Key` header so retried requests return the cached outcome instead of minting duplicate vouchers.
- **Partial Voucher Ledger:** Tracks `initial_amount_cents` separately from `remaining_amount_cents` using integer-cent math to eliminate floating-point rounding drift.
- **Role-Based Access Control (RBAC):** JWT authentication separates `PASSENGER` self-service flows from `AGENT` triage, PNR lookup, rebooking, and audit inspection.
- **Automated Verification:** Backend unit/API coverage with **Pytest** and end-to-end user flow coverage with **Playwright** running in GitHub Actions.

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS |
| **Backend** | Python, Django, Django REST Framework, SimpleJWT |
| **Database** | PostgreSQL |
| **Testing & CI** | Pytest, Playwright, GitHub Actions |
| **Deployment** | Vercel (Frontend), Render / Railway (Backend & PostgreSQL) |

## Architecture Overview

```text
[ React + TypeScript SPA ]
           │  HTTPS / JSON + JWT + Idempotency-Key
           ▼
[ Django REST Framework API ]
   ├── Auth & RBAC (Passenger / Agent)
   ├── Atomic Booking & Rebooking Service (select_for_update)
   ├── Idempotent Refund & Voucher Ledger Service
   └── Immutable Audit Logger
           │
           ▼
[ PostgreSQL Database ]
```

## Database Schema

| Table | Responsibility |
| :--- | :--- |
| `users` | Account credentials and role (`PASSENGER` or `AGENT`) |
| `trips` | Route origin/destination, departure time, integer `price_cents`, seat inventory |
| `tickets` | Unique PNR code, seat assignment, state machine (`ACTIVE`, `REBOOKED`, `CANCELLED_VOUCHERED`) |
| `vouchers` | Issued credit code, source ticket FK, initial & remaining cent balances, expiration |
| `idempotency_keys` | Stored request keys + cached JSONB responses for safe retries |
| `audit_logs` | Immutable log of every booking, rebooking, and refund action with actor & metadata |

## REST API Contract

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register/` | Public | Register a new passenger account |
| `POST` | `/api/auth/login/` | Public | Issue JWT access and refresh tokens |
| `GET` | `/api/trips/` | Public | Search trips (`?origin=&destination=&date=`) |
| `POST` | `/api/tickets/` | Auth | Book a seat atomically with optional `voucher_code` |
| `GET` | `/api/tickets/` | Auth | List own tickets (Passenger) or search all by `?pnr=&status=` (Agent) |
| `POST` | `/api/tickets/{pnr}/cancel/` | Auth | Idempotently cancel an `ACTIVE` ticket and mint a voucher |
| `POST` | `/api/tickets/{pnr}/rebook/` | Auth | Atomically move an `ACTIVE` ticket to a new trip and settle fare delta |
| `GET` | `/api/vouchers/` | Auth | List vouchers and remaining balances |
| `GET` | `/api/audit-logs/` | Agent | Paginated audit trail of ticket and voucher mutations |

## Planned Repository Structure

```text
routeledger/
├── backend/          # Django REST API, models, services, Pytest suite
├── frontend/         # Vite + React + TypeScript application
├── e2e/              # Playwright end-to-end test specs
├── DECISIONS.md      # Architecture Decision Records (ADRs)
└── README.md
```

## Development Roadmap

- [x] **Slice 0:** Monorepo scaffold, PostgreSQL connection, `/api/health/` endpoint, React health check
- [X] **Slice 1:** User auth (JWT) & RBAC (`PASSENGER` / `AGENT`) + seeded trip search
- [ ] **Slice 2:** Atomic seat booking with `select_for_update()` & voucher balance redemption
- [ ] **Slice 3:** Idempotent ticket cancellation → voucher minting + lost-ticket rebooking
- [ ] **Slice 4:** Agent support console, immutable audit logs, Playwright E2E suite & CI/CD deployment

## Architecture Decisions

Key technical trade-offs (money representation, database choice, idempotency strategy, and test architecture) are documented in [`DECISIONS.md`](./DECISIONS.md).