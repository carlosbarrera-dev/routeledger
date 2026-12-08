# Architecture Decision Records (ADRs)

This document captures key technical trade-offs made while building **RouteLedger**, the alternatives considered, and why each decision was chosen.

---

## ADR-001: Store Monetary Values as Integer Cents
* **Status:** Accepted
* **Decision:** Store all fares, payments, and voucher balances as integer cents (e.g., `4500` for `$45.00`) across PostgreSQL (`IntegerField` / `BigIntegerField`), API payloads (`*_cents`), and TypeScript interfaces, formatting to dollars only in the UI.
* **Alternatives Considered:** IEEE-754 floating-point numbers (`FloatField`), fixed-precision `DecimalField` serialized as strings.
* **Rationale:** Floating-point arithmetic introduces rounding drift (`0.1 + 0.2 !== 0.3`), which corrupts partial voucher balances and fare-difference calculations. Integer cents keep arithmetic exact in both Python and JavaScript/TypeScript without string-to-decimal parsing bugs on the frontend.

---

## ADR-002: Use PostgreSQL Over SQLite from Day One
* **Status:** Accepted
* **Decision:** Use PostgreSQL for both local development and production instead of prototyping on Django's default SQLite database.
* **Alternatives Considered:** SQLite locally with PostgreSQL in production.
* **Rationale:** Core features of RouteLedger rely on PostgreSQL-specific capabilities—specifically row-level locking (`select_for_update()`) to prevent race conditions during seat booking, partial unique constraints on active seats, and `JSONB` columns for cached idempotency responses and audit metadata. Developing on SQLite would hide concurrency bugs until deployment.

---

## ADR-003: Require an `Idempotency-Key` Header for Refund Mutations
* **Status:** Accepted
* **Decision:** Require clients to send a unique `Idempotency-Key` (UUID) on `POST /api/tickets/{pnr}/cancel/`. The server stores the key and resulting JSON response inside the same database transaction as the cancellation.
* **Alternatives Considered:** Frontend button disabling only; relying solely on checking ticket status.
* **Rationale:** Disabling a UI button does not protect against network timeouts, mobile/browser retries, or concurrent API calls. Persisting idempotency keys guarantees that retrying a timed-out refund request returns the original voucher response cleanly instead of returning a confusing error or minting a second voucher.

---

## ADR-004: Monorepo Layout with Dedicated Playwright E2E Suite
* **Status:** Accepted
* **Decision:** Keep `/backend`, `/frontend`, and `/e2e` inside a single repository rather than splitting backend and frontend into separate repos.
* **Alternatives Considered:** Separate `routeledger-api` and `routeledger-web` repositories.
* **Rationale:** A monorepo allows API contract changes, TypeScript types, and Playwright end-to-end tests to evolve in atomic commits and run together in a single GitHub Actions pipeline. It also makes the entire full-stack architecture immediately reviewable from one URL.