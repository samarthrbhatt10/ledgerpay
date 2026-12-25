import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from './server.ts';

function formatResult(passed, name, detail) {
  const label = passed ? 'PASS' : 'FAIL';
  console.log(`[${label}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function runSuite() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledgerpay-test-'));
  const dbPath = path.join(tempDir, 'test-ledger.db');
  const { app, store } = createApp({ dbPath });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let failures = 0;

  async function runCheck(name, fn) {
    try {
      const detail = await fn();
      formatResult(true, name, detail);
    } catch (err) {
      failures += 1;
      formatResult(false, name, err instanceof Error ? err.message : String(err));
    }
  }

  try {
    // 1. Seed invariants and wallet tags
    await runCheck('Initial seed balances reconcile and wallet tags are set', async () => {
      const walletsRes = await fetch(`${baseUrl}/api/wallets`);
      assert.equal(walletsRes.status, 200);
      const { wallets } = await walletsRes.json();

      const aarav = wallets.find((w) => w.id === 'wallet-aarav');
      const priya = wallets.find((w) => w.id === 'wallet-priya');
      const chai = wallets.find((w) => w.id === 'wallet-chai');

      assert.equal(aarav.wallet_type, 'PERSONAL');
      assert.equal(aarav.balance_paise, 500000);
      assert.equal(priya.wallet_type, 'PERSONAL');
      assert.equal(priya.balance_paise, 250000);
      assert.equal(chai.wallet_type, 'MERCHANT');
      assert.equal(chai.balance_paise, 120000);

      const recRes = await fetch(`${baseUrl}/api/reconcile`);
      const rec = await recRes.json();
      assert.equal(rec.reconciled, true);
      assert.equal(rec.wallet_balance_sum_paise, 0);
      assert.equal(rec.ledger_delta_paise, 0);
      return `Aarav ₹5,000.00, Priya ₹2,500.00, Chai Shop (MERCHANT) ₹1,200.00, Δ = 0 paise`;
    });

    // 2. Duplicate transfer with same Idempotency-Key executes once and replays cached response
    const sharedKey = `idem-${crypto.randomUUID()}`;
    const merchantPayload = {
      from_wallet_id: 'wallet-priya',
      to_wallet_id: 'wallet-chai',
      amount_paise: 15000,
      reference_note: 'Idempotent chai test',
    };

    await runCheck('Duplicate transfer with same Idempotency-Key executes once & replays', async () => {
      const first = await fetch(`${baseUrl}/api/wallet/transfer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': sharedKey,
        },
        body: JSON.stringify(merchantPayload),
      });
      assert.equal(first.status, 201);
      assert.equal(first.headers.get('X-Idempotency-Replayed'), 'false');
      const firstBody = await first.json();
      assert.equal(firstBody.transaction.tx_type, 'MERCHANT_PAY');
      assert.equal(firstBody.balances.source_balance_paise, 235000);
      assert.equal(firstBody.balances.destination_balance_paise, 135000);

      const second = await fetch(`${baseUrl}/api/wallet/transfer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': sharedKey,
        },
        body: JSON.stringify(merchantPayload),
      });
      assert.equal(second.status, 201);
      assert.equal(second.headers.get('X-Idempotency-Replayed'), 'true');
      const secondBody = await second.json();
      assert.equal(secondBody.transaction.id, firstBody.transaction.id);

      const walletCheck = await fetch(`${baseUrl}/api/wallets/wallet-priya`);
      const { wallet } = await walletCheck.json();
      assert.equal(wallet.balance_paise, 235000);

      return `tx=${firstBody.transaction.id} tagged MERCHANT_PAY, replayed cleanly, Priya balance unchanged at ₹2,350.00`;
    });

    // 3. Same Idempotency-Key with different payload returns 409 Conflict
    await runCheck('Same Idempotency-Key with different amount returns 409 Conflict', async () => {
      const conflict = await fetch(`${baseUrl}/api/wallet/transfer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': sharedKey,
        },
        body: JSON.stringify({
          ...merchantPayload,
          amount_paise: 99000,
        }),
      });
      assert.equal(conflict.status, 409);
      const body = await conflict.json();
      assert.equal(body.error.code, 'IDEMPOTENCY_KEY_REUSE_MISMATCH');
      return `HTTP 409 (${body.error.code})`;
    });

    // 4. 10 concurrent Rs. 1,000 transfers from Rs. 5,000 wallet (Aarav)
    await runCheck('10 concurrent ₹1,000 transfers from ₹5,000 wallet: 5 succeed, 5 return 422', async () => {
      const requests = Array.from({ length: 10 }, (_, idx) =>
        fetch(`${baseUrl}/api/wallet/transfer`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': `race-${idx}-${crypto.randomUUID()}`,
          },
          body: JSON.stringify({
            from_wallet_id: 'wallet-aarav',
            to_wallet_id: 'wallet-priya',
            amount_paise: 100000,
            reference_note: `Concurrent race #${idx + 1}`,
          }),
        }).then(async (res) => ({ status: res.status, body: await res.json() }))
      );

      const results = await Promise.all(requests);
      const succeeded = results.filter((r) => r.status === 201);
      const rejected = results.filter((r) => r.status === 422);

      assert.equal(succeeded.length, 5, `Expected 5 succeeded, got ${succeeded.length}`);
      assert.equal(rejected.length, 5, `Expected 5 rejected (422), got ${rejected.length}`);
      for (const fail of rejected) {
        assert.equal(fail.body.error.code, 'INSUFFICIENT_FUNDS');
      }

      const aaravRes = await fetch(`${baseUrl}/api/wallets/wallet-aarav`);
      const { wallet: aarav } = await aaravRes.json();
      assert.equal(aarav.balance_paise, 0);

      return `5× HTTP 201, 5× HTTP 422 (INSUFFICIENT_FUNDS), Aarav final balance = ₹0.00 (0 paise)`;
    });

    // 5. Immutability trigger blocks DELETE / UPDATE on ledger_entries
    await runCheck('Ledger immutability triggers reject UPDATE/DELETE mutations', async () => {
      assert.throws(() => {
        store.db.prepare('DELETE FROM ledger_entries WHERE id = 1').run();
      }, /immutable/);
      assert.throws(() => {
        store.db.prepare('UPDATE ledger_entries SET amount_paise = 1 WHERE id = 1').run();
      }, /immutable/);
      return 'SQLite triggers blocked DELETE and UPDATE on ledger_entries';
    });

    // 6. CSV Export endpoint and formula-injection protection
    await runCheck('CSV export returns valid text/csv with formula neutralization', async () => {
      const dangerousKey = `csv-safe-${crypto.randomUUID()}`;
      const topup = await fetch(`${baseUrl}/api/wallet/topup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': dangerousKey,
        },
        body: JSON.stringify({
          wallet_id: 'wallet-chai',
          amount_paise: 5000,
          reference_note: '=CMD|calc',
        }),
      });
      assert.equal(topup.status, 201);

      const csvRes = await fetch(`${baseUrl}/api/wallets/wallet-chai/export.csv`);
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.headers.get('content-type') || '', /text\/csv/);
      assert.match(csvRes.headers.get('content-disposition') || '', /ledgerpay-wallet-chai-statement\.csv/);
      const text = await csvRes.text();
      assert.match(text, /entry_id,transaction_id,timestamp_utc/);
      assert.match(text, /'=CMD\|calc/);
      assert.match(text, /MERCHANT_PAY/);
      return 'HTTP 200 text/csv, header valid, formula note neutralized';
    });

    // 7. Global reconciliation after all mutations
    await runCheck('Global reconciliation confirms Δ = 0 paise', async () => {
      const recRes = await fetch(`${baseUrl}/api/reconcile`);
      assert.equal(recRes.status, 200);
      const rec = await recRes.json();
      assert.equal(rec.reconciled, true);
      assert.equal(rec.wallet_balance_sum_paise, 0);
      assert.equal(rec.total_debits_paise, rec.total_credits_paise);
      assert.equal(rec.ledger_delta_paise, 0);
      assert.equal(rec.ledger_entry_count, rec.transaction_count * 2);
      return `SUM(balance_paise)=0, Debits=${rec.total_debits_paise}p, Credits=${rec.total_credits_paise}p, ${rec.transaction_count} tx / ${rec.ledger_entry_count} entries`;
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    store.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }

  console.log('');
  if (failures > 0) {
    console.error(`FAILED: ${failures} check(s) failed.`);
    process.exit(1);
  }
  console.log('ALL CHECKS PASSED (7/7).');
}

runSuite().catch((err) => {
  console.error('Test suite crashed:', err);
  process.exit(1);
});
