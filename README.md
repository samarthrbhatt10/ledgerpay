# LedgerPay

Production-grade digital wallet and double-entry ledger console built in INR with integer-paise accounting, atomic SQLite transactions (`WAL` mode), strict idempotency replay, real-time reconciliation proof, and formula-safe CSV statement exports.

## Design Note: Scaling to 10M Users & 2,000 TPS

1. **Sharded PostgreSQL over SQLite:** Partition wallets and ledger tables across PostgreSQL shards by `wallet_id` (consistent hashing) to remove SQLite's single-writer lock ceiling while keeping single-shard ACID transactions fast.
2. **Deterministic Lock Ordering & Serializable Balance Checks:** Always lock the two participating wallet rows in ascending lexicographical `wallet_id` order (`SELECT ... FOR UPDATE`) to eliminate deadlocks during bidirectional hot-account transfers.
3. **Outbox + Two-Phase Cross-Shard Settlement:** For transfers spanning shards, commit a pending reservation on the source shard with a transactional outbox event and settle the destination credit idempotently via Kafka + reconciliation worker; keep single-shard transfers synchronous.
4. **Hot Merchant Account Striping:** High-throughput merchants (e.g., `Chai Shop` at scale) avoid row contention by striping incoming credits across N sub-ledger buckets (`wallet-chai#0..31`) and aggregating balances asynchronously via materialized views or Redis counters.
5. **Distributed Idempotency Store & Key TTL:** Move `idempotency_keys` into a partitioned table (indexed on `(tenant_id, key)`) with a 24–72 hour hot TTL and cold archival, fronted by Redis `SET NX` in-flight guards to coalesce duplicate retries cleanly.
6. **Continuous Asynchronous Reconciliation & Read Replicas:** Route ledger reads and CSV exports to read replicas with cursor pagination, while a streaming verifier continuously asserts `SUM(DEBIT) == SUM(CREDIT)` per shard and per settlement window, alerting immediately on any non-zero delta.

## Quick Start & Verification

```bash
# 1. Install dependencies
npm install

# 2. Boot the Express API + React console on http://localhost:3000
npm start
# (or `npm run dev` to run via tsx)

# 3. Run the 7-check automated proof suite against an isolated temp DB
npm test

# 4. Run pure money & CSV helper unit tests
npx tsx --test src/lib/ledgerMath.test.ts

# 5. Build the production frontend into dist/
npm run build
```

## Architecture Overview

- **`db.js` — Double-Entry Ledger Engine (`better-sqlite3`, WAL mode)**
  - Enforces integer-only money (`balance_paise`, `amount_paise`) — zero floats in storage or arithmetic.
  - Enforces non-negative user wallet balances at the engine level (`CHECK (is_system = 1 OR balance_paise >= 0)`).
  - Tags wallets explicitly as `PERSONAL`, `MERCHANT`, or `SYSTEM` (`bank-system`); transfers targeting a `MERCHANT` wallet (e.g., `Chai Shop`) are recorded as `MERCHANT_PAY`.
  - Every `TOPUP`, `TRANSFER`, and `MERCHANT_PAY` executes inside `db.transaction(...).immediate()` and atomically writes:
    1. One immutable row in `transactions`.
    2. Two immutable rows in `ledger_entries` (`DEBIT` and `CREDIT`, each storing `balance_after_paise`).
    3. One cached entry in `idempotency_keys` (`key`, `request_hash`, `status_code`, `response_json`).
  - Database triggers block `UPDATE` and `DELETE` on `transactions` and `ledger_entries`.
- **`server.ts` — Express REST API & Vite Host**
  - Structured JSON errors (`{ error: { code, message } }`), strict `Idempotency-Key` header validation, `X-Idempotency-Replayed` & `X-Response-Time-Ms` headers, and RFC 4180 CSV export with spreadsheet formula-injection neutralization.
- **`src/` — React + Tailwind v4 Operational Console**
  - Two-column desktop layout modeled after Mercury Bank, Stripe Dashboard, and Linear (`Inter` + `JetBrains Mono` with `tabular-nums`).
- **`src/lib/ledgerMath.ts` / `ledgerMath.test.ts` — Pure Money & CSV Helpers**
  - String-to-paise parsing via `BigInt` (zero floating-point drift), Indian currency formatting, key truncation, and CSV cell sanitization.
- **`test.js` — Automated Verification Proof Suite**
  - Spins up an isolated temporary SQLite database and HTTP server to prove idempotency replay, `409 Conflict` payload mismatch detection, 10-way concurrent overdraft race protection, immutability triggers, CSV safety, and global zero-sum reconciliation.

## API Endpoints

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/wallets` | Lists user wallets (`PERSONAL` / `MERCHANT`) and balances in paise |
| `GET` | `/api/wallets/:id` | Fetches a single wallet and entry count |
| `GET` | `/api/wallets/:id/ledger` | Returns immutable ledger entries for a wallet |
| `GET` | `/api/wallets/:id/export.csv` | Downloads RFC 4180 CSV statement (formula-safe) |
| `POST` | `/api/wallet/topup` | Credits a wallet from `bank-system` (requires `Idempotency-Key`) |
| `POST` | `/api/wallet/transfer` | Transfers between wallets; auto-tags `MERCHANT_PAY` when destination is `MERCHANT` (requires `Idempotency-Key`) |
| `GET` | `/api/reconcile` | Verifies `SUM(balance_paise) == 0` and `SUM(DEBIT) == SUM(CREDIT)` |
