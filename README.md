# RouteLedger

[![RouteLedger CI](https://github.com/carlosbarrera-dev/routeledger/actions/workflows/ci.yml/badge.svg)](https://github.com/carlosbarrera-dev/routeledger/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-000000?logo=vercel)](https://routeledger-lac.vercel.app)

**Live App:** [routeledger-lac.vercel.app](https://routeledger-lac.vercel.app) · **API Health Check:** [routeledger-api.onrender.com/api/health/](https://routeledger-api.onrender.com/api/health/)

| Fare-difference rebooking | Agent SLA support console |
| :---: | :---: |
| [![Rebooking modal showing the additional charge due when moving to a higher-fare trip](docs/screenshots/rebooking.png)](docs/screenshots/rebooking.png) | [![Agent SLA Support Console with two support cases flagged SLA BREACHED](docs/screenshots/sla-console.png)](docs/screenshots/sla-console.png) |

**Immutable audit trail:** one ticket booked, rebooked, and refunded to a voucher

[![Audit Trail table listing BOOKED, REBOOKED, and REFUNDED events with actor and fare details](docs/screenshots/audit-trail.png)](docs/screenshots/audit-trail.png)

> **Quick Test:** Use the one-click **Passenger Demo** (includes `$50.00` voucher `DEMO50`) or **Agent Demo** (unlocks SLA Support Console & Audit Trail) buttons on the login screen. *Note: The backend runs on Render's free tier, so the first request after inactivity may take ~30–50 seconds to wake up.*

A full-stack passenger transit ticketing, fare-difference rebooking, idempotent voucher refund, and SLA support operations platform built with **React, TypeScript, Tailwind CSS, Django REST Framework, PostgreSQL, and Playwright**.

Designed around real-world intercity bus ticketing operations—where concurrent seat reservations, partial voucher redemptions, double-click refund retries, and missed-bus SLA escalations require strict transactional guarantees.

---

## Core Engineering Highlights

* **Zero-Drift Integer Money (ADR-001):** All fares, voucher balances, cash splits, and rebooking differences are stored and computed strictly in integer cents (`price_cents`, `remaining_amount_cents`) to eliminate floating-point rounding errors.
* **Concurrency-Safe Seat Inventory (ADR-002):** Seat reservations and rebookings execute inside `transaction.atomic()` using PostgreSQL row-level locks (`select_for_update()`), enforced by a partial unique constraint (`unique_active_seat_per_trip`). Multi-trip rebookings acquire `Trip` locks in ascending ID order to prevent deadlocks.
* **Idempotent Financial Mutations (ADR-003):** Ticket cancellations (`cancel-to-voucher`) and fare-difference rebookings require an `Idempotency-Key` header backed by `IdempotencyRecord`. Retried requests replay the original response without minting duplicate vouchers or double-releasing seats.
* **Server-Side RBAC & Immutable Audit Trail:** Custom `PASSENGER` and `AGENT` roles are enforced via DRF permission classes (`IsAgent`), returning `403 Forbidden` to unauthorized calls while recording every `BOOKED`, `REBOOKED`, and `REFUNDED` event in an append-only `AuditLog`.
* **SLA Support Operations Console:** Priority-driven SLA deadlines (Urgent: 2h, High: 6h, Medium: 24h, Low: 48h) with live breach detection, agent claiming, and resolution tracking.

See [`DECISIONS.md`](./DECISIONS.md) for the full Architecture Decision Records (ADRs).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS |
| **Backend** | Python, Django, Django REST Framework, SimpleJWT |
| **Database** | PostgreSQL 16 (row-level locking, partial unique constraints) |
| **Testing** | Pytest, pytest-django (multi-threaded concurrency tests), Playwright E2E |
| **CI/CD** | GitHub Actions (backend tests, frontend build, full-stack Playwright E2E) |

---

## API Overview

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health/` | Public | Service & PostgreSQL connectivity check |
| `POST` | `/api/auth/register/` | Public | Register a new passenger account |
| `POST` | `/api/auth/login/` | Public | Issue JWT access/refresh tokens + user profile |
| `GET` | `/api/trips/` | Public | Search upcoming trips by `origin`, `destination`, and `date` |
| `GET`, `POST` | `/api/tickets/` | Authenticated | List tickets or atomically book a seat with optional voucher |
| `POST` | `/api/tickets/{id}/rebook/` | Authenticated | Idempotent rebooking with automatic fare-diff charge or change voucher |
| `POST` | `/api/tickets/{id}/cancel-to-voucher/` | Authenticated | Idempotent cancellation releasing seat and minting 180-day voucher |
| `GET` | `/api/vouchers/` | Authenticated | View passenger voucher wallet (or all vouchers for agents) |
| `GET`, `POST` | `/api/support-cases/` | Authenticated | Open support cases and filter SLA-breached queue (`?breached=true`) |
| `PATCH` | `/api/support-cases/{id}/` | **Agent Only** | Claim, prioritize, reopen, or resolve support cases |
| `GET` | `/api/audit-logs/` | **Agent Only** | Filter immutable financial and ticketing audit history |

---

## Delivery Roadmap

- [x] **Slice 1:** Project scaffolding, PostgreSQL setup, custom email/role Auth (JWT), and searchable Trip catalog.
- [x] **Slice 2:** Atomic seat booking with `select_for_update()`, partial voucher redemption, My Tickets, and Voucher Wallet UI.
- [x] **Slice 3:** Idempotent `cancel-to-voucher` refunds and 3-way fare-difference rebooking (higher fare charge, lower fare auto-voucher, even exchange).
- [x] **Slice 4:** Agent-only `IsAgent` RBAC, SLA support case triage queue, and immutable Audit Trail console.
- [x] **Slice 5:** Automated `pytest` backend suite (including 5-thread concurrency test), Playwright E2E smoke suite, and GitHub Actions CI pipeline.

---

## Local Quickstart

### Prerequisites
* Python 3.12+ (tested on 3.14)
* Node.js 20+
* PostgreSQL 16 running locally with a `routeledger` database

### 1. Backend Setup
```bash
cd backend
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env  # Update DATABASE_URL with your local PostgreSQL credentials
python manage.py migrate
python manage.py seed_data
python manage.py runserver
```

### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.example .env  # Defaults to VITE_API_URL=[http://127.0.0.1:8000](http://127.0.0.1:8000)
npm run dev
```

Open **`http://localhost:5173`** and sign in with the one-click demo buttons or credentials below:

| Role | Email | Password | Seeded Extras |
| :--- | :--- | :--- | :--- |
| **Passenger** | `passenger@routeledger.com` | `PassengerPass123!` | `$50.00` voucher (`DEMO50`) |
| **Agent** | `agent@routeledger.com` | `AgentPass123!` | Full SLA Console + Audit Trail access |

---

## Running Tests

### Backend Unit, Concurrency & Idempotency Tests
```bash
cd backend
pytest
```

### End-to-End Browser Smoke Tests (Playwright)
With both Django (`127.0.0.1:8000`) and Vite (`localhost:5173`) running:
```bash
cd e2e
npm install
npx playwright install chromium
npx playwright test
```