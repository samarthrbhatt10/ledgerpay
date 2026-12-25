import crypto from 'node:crypto';
import Database from 'better-sqlite3';

export const SYSTEM_WALLET_ID = 'bank-system';
export const MAX_AMOUNT_PAISE = 100_000_000; // Rs. 10,00,000.00 safety ceiling per tx
export const MAX_NOTE_LENGTH = 160;
export const MAX_IDEMPOTENCY_KEY_LENGTH = 128;

export class LedgerError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = 'LedgerError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function hashRequestPayload(payload) {
  const canonical = JSON.stringify(payload, Object.keys(payload).sort());
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function assertPositiveIntegerPaise(value, fieldName = 'amount_paise') {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new LedgerError(400, 'INVALID_AMOUNT', `${fieldName} must be an integer number of paise.`);
  }
  if (value <= 0) {
    throw new LedgerError(400, 'INVALID_AMOUNT', `${fieldName} must be greater than zero.`);
  }
  if (value > MAX_AMOUNT_PAISE) {
    throw new LedgerError(
      400,
      'AMOUNT_LIMIT_EXCEEDED',
      `${fieldName} exceeds single transaction limit of ₹10,00,000.00.`
    );
  }
  return value;
}

export function assertIdempotencyKey(rawKey) {
  if (typeof rawKey !== 'string') {
    throw new LedgerError(400, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header is required.');
  }
  const key = rawKey.trim();
  if (!key) {
    throw new LedgerError(400, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header cannot be empty.');
  }
  if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new LedgerError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      `Idempotency-Key must be at most ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`
    );
  }
  if (!/^[A-Za-z0-9._:-]+$/.test(key)) {
    throw new LedgerError(
      400,
      'INVALID_IDEMPOTENCY_KEY',
      'Idempotency-Key may only contain letters, numbers, dots, underscores, colons, and hyphens.'
    );
  }
  return key;
}

export function sanitizeNote(rawNote, fallback = '') {
  if (rawNote === undefined || rawNote === null) {
    return fallback;
  }
  if (typeof rawNote !== 'string') {
    throw new LedgerError(400, 'INVALID_NOTE', 'Reference note must be a string.');
  }
  return rawNote.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_LENGTH);
}

export function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatPaisePlain(paise) {
  const isNeg = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  return `${isNeg ? '-' : ''}${rupees}.${rem}`;
}

export function createLedgerStore(dbPath = process.env.DB_PATH || 'ledgerpay.db') {
  const db = new Database(dbPath);

  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      wallet_type TEXT NOT NULL CHECK (wallet_type IN ('SYSTEM', 'PERSONAL', 'MERCHANT')),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
      is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
      balance_paise INTEGER NOT NULL DEFAULT 0 CHECK (is_system = 1 OR balance_paise >= 0),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      tx_type TEXT NOT NULL CHECK (tx_type IN ('TOPUP', 'TRANSFER', 'MERCHANT_PAY')),
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      source_wallet_id TEXT NOT NULL REFERENCES wallets(id),
      destination_wallet_id TEXT NOT NULL REFERENCES wallets(id),
      reference_note TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      CHECK (source_wallet_id != destination_wallet_id)
    );

    CREATE TABLE IF NOT EXISTS ledger_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id TEXT NOT NULL REFERENCES transactions(id),
      wallet_id TEXT NOT NULL REFERENCES wallets(id),
      counterparty_wallet_id TEXT NOT NULL REFERENCES wallets(id),
      direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      balance_after_paise INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_ledger_wallet_created
      ON ledger_entries (wallet_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_ledger_tx
      ON ledger_entries (transaction_id);

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      request_hash TEXT NOT NULL,
      status_code INTEGER NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Enforce ledger immutability at the database engine layer
    CREATE TRIGGER IF NOT EXISTS trg_ledger_entries_no_update
    BEFORE UPDATE ON ledger_entries
    BEGIN
      SELECT RAISE(ABORT, 'ledger_entries is immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_ledger_entries_no_delete
    BEFORE DELETE ON ledger_entries
    BEGIN
      SELECT RAISE(ABORT, 'ledger_entries is immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_transactions_no_update
    BEFORE UPDATE ON transactions
    BEGIN
      SELECT RAISE(ABORT, 'transactions is immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_transactions_no_delete
    BEFORE DELETE ON transactions
    BEGIN
      SELECT RAISE(ABORT, 'transactions is immutable');
    END;
  `);

  // Prepared statements
  const stmtGetWallet = db.prepare(`
    SELECT id, name, wallet_type, currency, is_system, balance_paise, created_at
    FROM wallets WHERE id = ?
  `);

  const stmtListUserWallets = db.prepare(`
    SELECT id, name, wallet_type, currency, is_system, balance_paise, created_at
    FROM wallets
    WHERE is_system = 0
    ORDER BY
      CASE id
        WHEN 'wallet-aarav' THEN 1
        WHEN 'wallet-priya' THEN 2
        WHEN 'wallet-chai' THEN 3
        ELSE 4
      END,
      name ASC
  `);

  const stmtListAllWallets = db.prepare(`
    SELECT id, name, wallet_type, currency, is_system, balance_paise, created_at
    FROM wallets
    ORDER BY is_system DESC, name ASC
  `);

  const stmtInsertWallet = db.prepare(`
    INSERT INTO wallets (id, name, wallet_type, currency, is_system, balance_paise, created_at)
    VALUES (?, ?, ?, 'INR', ?, 0, ?)
  `);

  const stmtGetIdempotency = db.prepare(`
    SELECT key, request_hash, status_code, response_json, created_at
    FROM idempotency_keys WHERE key = ?
  `);

  const stmtInsertIdempotency = db.prepare(`
    INSERT INTO idempotency_keys (key, request_hash, status_code, response_json, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const stmtDebitWallet = db.prepare(`
    UPDATE wallets
    SET balance_paise = balance_paise - ?
    WHERE id = ? AND (is_system = 1 OR balance_paise >= ?)
  `);

  const stmtCreditWallet = db.prepare(`
    UPDATE wallets
    SET balance_paise = balance_paise + ?
    WHERE id = ?
  `);

  const stmtInsertTransaction = db.prepare(`
    INSERT INTO transactions (
      id, tx_type, amount_paise, source_wallet_id, destination_wallet_id,
      reference_note, idempotency_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const stmtInsertLedgerEntry = db.prepare(`
    INSERT INTO ledger_entries (
      transaction_id, wallet_id, counterparty_wallet_id, direction,
      amount_paise, balance_after_paise, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const stmtGetWalletLedger = db.prepare(`
    SELECT
      le.id AS entry_id,
      le.transaction_id,
      le.wallet_id,
      le.counterparty_wallet_id,
      cp.name AS counterparty_name,
      cp.wallet_type AS counterparty_type,
      t.tx_type,
      le.direction,
      le.amount_paise,
      le.balance_after_paise,
      t.reference_note,
      t.idempotency_key,
      le.created_at
    FROM ledger_entries le
    INNER JOIN transactions t ON t.id = le.transaction_id
    INNER JOIN wallets cp ON cp.id = le.counterparty_wallet_id
    WHERE le.wallet_id = ?
    ORDER BY le.id DESC
    LIMIT ?
  `);

  const stmtWalletTxCount = db.prepare(`
    SELECT COUNT(*) AS count FROM ledger_entries WHERE wallet_id = ?
  `);

  const stmtReconcileWallets = db.prepare(`
    SELECT COALESCE(SUM(balance_paise), 0) AS total_balance_paise, COUNT(*) AS wallet_count
    FROM wallets
  `);

  const stmtReconcileLedger = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_paise ELSE 0 END), 0) AS total_debits_paise,
      COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_paise ELSE 0 END), 0) AS total_credits_paise,
      COUNT(*) AS entry_count
    FROM ledger_entries
  `);

  const stmtTransactionCount = db.prepare(`
    SELECT COUNT(*) AS transaction_count FROM transactions
  `);

  function checkIdempotencyReplay(key, requestHash) {
    const existing = stmtGetIdempotency.get(key);
    if (!existing) {
      return null;
    }
    if (existing.request_hash !== requestHash) {
      throw new LedgerError(
        409,
        'IDEMPOTENCY_KEY_REUSE_MISMATCH',
        'This Idempotency-Key was already used with a different request payload.'
      );
    }
    return {
      statusCode: existing.status_code,
      body: JSON.parse(existing.response_json),
      replayed: true,
    };
  }

  function commitDoubleEntry({
    sourceWalletId,
    destinationWalletId,
    amountPaise,
    txType,
    referenceNote,
    idempotencyKey,
    requestHash,
    timestamp = new Date().toISOString(),
  }) {
    const source = stmtGetWallet.get(sourceWalletId);
    if (!source) {
      throw new LedgerError(404, 'WALLET_NOT_FOUND', `Source wallet '${sourceWalletId}' was not found.`);
    }
    const destination = stmtGetWallet.get(destinationWalletId);
    if (!destination) {
      throw new LedgerError(
        404,
        'WALLET_NOT_FOUND',
        `Destination wallet '${destinationWalletId}' was not found.`
      );
    }
    if (source.id === destination.id) {
      throw new LedgerError(400, 'SELF_TRANSFER_NOT_ALLOWED', 'Source and destination wallets must differ.');
    }

    const debitResult = stmtDebitWallet.run(amountPaise, source.id, amountPaise);
    if (debitResult.changes !== 1) {
      throw new LedgerError(
        422,
        'INSUFFICIENT_FUNDS',
        `Insufficient funds in ${source.name}. Available balance is ₹${formatPaisePlain(source.balance_paise)}, attempted debit is ₹${formatPaisePlain(amountPaise)}.`
      );
    }

    stmtCreditWallet.run(amountPaise, destination.id);

    const updatedSource = stmtGetWallet.get(source.id);
    const updatedDestination = stmtGetWallet.get(destination.id);
    const transactionId = `tx_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    stmtInsertTransaction.run(
      transactionId,
      txType,
      amountPaise,
      source.id,
      destination.id,
      referenceNote,
      idempotencyKey,
      timestamp
    );

    const debitEntry = stmtInsertLedgerEntry.run(
      transactionId,
      source.id,
      destination.id,
      'DEBIT',
      amountPaise,
      updatedSource.balance_paise,
      timestamp
    );

    const creditEntry = stmtInsertLedgerEntry.run(
      transactionId,
      destination.id,
      source.id,
      'CREDIT',
      amountPaise,
      updatedDestination.balance_paise,
      timestamp
    );

    const responseBody = {
      transaction: {
        id: transactionId,
        tx_type: txType,
        amount_paise: amountPaise,
        source_wallet_id: source.id,
        destination_wallet_id: destination.id,
        reference_note: referenceNote,
        idempotency_key: idempotencyKey,
        created_at: timestamp,
      },
      ledger_entries: [
        {
          id: Number(debitEntry.lastInsertRowid),
          wallet_id: source.id,
          direction: 'DEBIT',
          amount_paise: amountPaise,
          balance_after_paise: updatedSource.balance_paise,
        },
        {
          id: Number(creditEntry.lastInsertRowid),
          wallet_id: destination.id,
          direction: 'CREDIT',
          amount_paise: amountPaise,
          balance_after_paise: updatedDestination.balance_paise,
        },
      ],
      balances: {
        source_balance_paise: updatedSource.balance_paise,
        destination_balance_paise: updatedDestination.balance_paise,
      },
    };

    const statusCode = 201;
    stmtInsertIdempotency.run(
      idempotencyKey,
      requestHash,
      statusCode,
      JSON.stringify(responseBody),
      timestamp
    );

    return {
      statusCode,
      body: responseBody,
      replayed: false,
    };
  }

  const executeTopupTx = db.transaction((params) => {
    const key = assertIdempotencyKey(params.idempotencyKey);
    const amountPaise = assertPositiveIntegerPaise(params.amount_paise, 'amount_paise');
    const walletId = typeof params.wallet_id === 'string' ? params.wallet_id.trim() : '';
    if (!walletId || walletId === SYSTEM_WALLET_ID) {
      throw new LedgerError(400, 'INVALID_WALLET', 'A valid non-system wallet_id is required.');
    }
    const note = sanitizeNote(params.reference_note, 'Bank settlement top-up');

    const requestHash = hashRequestPayload({
      action: 'TOPUP',
      wallet_id: walletId,
      amount_paise: amountPaise,
      reference_note: note,
    });

    const cached = checkIdempotencyReplay(key, requestHash);
    if (cached) {
      return cached;
    }

    return commitDoubleEntry({
      sourceWalletId: SYSTEM_WALLET_ID,
      destinationWalletId: walletId,
      amountPaise,
      txType: 'TOPUP',
      referenceNote: note,
      idempotencyKey: key,
      requestHash,
    });
  });

  const executeTransferTx = db.transaction((params) => {
    const key = assertIdempotencyKey(params.idempotencyKey);
    const amountPaise = assertPositiveIntegerPaise(params.amount_paise, 'amount_paise');
    const fromWalletId = typeof params.from_wallet_id === 'string' ? params.from_wallet_id.trim() : '';
    const toWalletId = typeof params.to_wallet_id === 'string' ? params.to_wallet_id.trim() : '';

    if (!fromWalletId || !toWalletId) {
      throw new LedgerError(400, 'INVALID_WALLET', 'Both from_wallet_id and to_wallet_id are required.');
    }
    if (fromWalletId === SYSTEM_WALLET_ID || toWalletId === SYSTEM_WALLET_ID) {
      throw new LedgerError(
        400,
        'SYSTEM_WALLET_RESTRICTED',
        'Transfers cannot target the bank-system settlement account. Use top-up instead.'
      );
    }
    const note = sanitizeNote(params.reference_note, '');

    const requestHash = hashRequestPayload({
      action: 'TRANSFER',
      from_wallet_id: fromWalletId,
      to_wallet_id: toWalletId,
      amount_paise: amountPaise,
      reference_note: note,
    });

    const cached = checkIdempotencyReplay(key, requestHash);
    if (cached) {
      return cached;
    }

    const destination = stmtGetWallet.get(toWalletId);
    if (!destination) {
      throw new LedgerError(404, 'WALLET_NOT_FOUND', `Destination wallet '${toWalletId}' was not found.`);
    }

    const txType = destination.wallet_type === 'MERCHANT' ? 'MERCHANT_PAY' : 'TRANSFER';

    return commitDoubleEntry({
      sourceWalletId: fromWalletId,
      destinationWalletId: toWalletId,
      amountPaise,
      txType,
      referenceNote: note,
      idempotencyKey: key,
      requestHash,
    });
  });

  const seedIfEmpty = db.transaction(() => {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM wallets').get();
    if (countRow.count > 0) {
      return;
    }

    const now = Date.now();
    const t = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString();

    stmtInsertWallet.run(SYSTEM_WALLET_ID, 'Bank Settlement', 'SYSTEM', 1, t(720));
    stmtInsertWallet.run('wallet-aarav', 'Aarav', 'PERSONAL', 0, t(720));
    stmtInsertWallet.run('wallet-priya', 'Priya', 'PERSONAL', 0, t(720));
    stmtInsertWallet.run('wallet-chai', 'Chai Shop', 'MERCHANT', 0, t(720));

    // Seed balances strictly through double-entry transactions so invariants hold from boot:
    // Final balances: bank-system = -870000, Aarav = 500000, Priya = 250000, Chai Shop = 120000
    const seeds = [
      {
        sourceWalletId: SYSTEM_WALLET_ID,
        destinationWalletId: 'wallet-aarav',
        amountPaise: 565000,
        txType: 'TOPUP',
        referenceNote: 'Initial bank deposit',
        idempotencyKey: 'seed-topup-aarav-0001',
        timestamp: t(320),
      },
      {
        sourceWalletId: SYSTEM_WALLET_ID,
        destinationWalletId: 'wallet-priya',
        amountPaise: 250000,
        txType: 'TOPUP',
        referenceNote: 'Initial bank deposit',
        idempotencyKey: 'seed-topup-priya-0001',
        timestamp: t(290),
      },
      {
        sourceWalletId: SYSTEM_WALLET_ID,
        destinationWalletId: 'wallet-chai',
        amountPaise: 55000,
        txType: 'TOPUP',
        referenceNote: 'Merchant float deposit',
        idempotencyKey: 'seed-topup-chai-0001',
        timestamp: t(240),
      },
      {
        sourceWalletId: 'wallet-aarav',
        destinationWalletId: 'wallet-chai',
        amountPaise: 45000,
        txType: 'MERCHANT_PAY',
        referenceNote: 'Team chai order',
        idempotencyKey: 'seed-pay-aarav-chai-0001',
        timestamp: t(140),
      },
      {
        sourceWalletId: 'wallet-aarav',
        destinationWalletId: 'wallet-priya',
        amountPaise: 20000,
        txType: 'TRANSFER',
        referenceNote: 'Cab fare share',
        idempotencyKey: 'seed-xfer-aarav-priya-0001',
        timestamp: t(75),
      },
      {
        sourceWalletId: 'wallet-priya',
        destinationWalletId: 'wallet-chai',
        amountPaise: 20000,
        txType: 'MERCHANT_PAY',
        referenceNote: 'Masala chai & bun maska',
        idempotencyKey: 'seed-pay-priya-chai-0001',
        timestamp: t(28),
      },
    ];

    for (const s of seeds) {
      commitDoubleEntry({
        ...s,
        requestHash: hashRequestPayload({
          action: 'SEED',
          key: s.idempotencyKey,
          amount_paise: s.amountPaise,
        }),
      });
    }
  });

  seedIfEmpty.immediate();

  return {
    db,
    listWallets() {
      return stmtListUserWallets.all().map((w) => ({
        ...w,
        is_system: Boolean(w.is_system),
        entry_count: stmtWalletTxCount.get(w.id).count,
      }));
    },
    getWallet(walletId) {
      const w = stmtGetWallet.get(walletId);
      if (!w) {
        return null;
      }
      return {
        ...w,
        is_system: Boolean(w.is_system),
        entry_count: stmtWalletTxCount.get(w.id).count,
      };
    },
    getWalletLedger(walletId, limit = 200) {
      const wallet = stmtGetWallet.get(walletId);
      if (!wallet) {
        throw new LedgerError(404, 'WALLET_NOT_FOUND', `Wallet '${walletId}' was not found.`);
      }
      const safeLimit = Math.min(Math.max(Number.isInteger(limit) ? limit : 200, 1), 1000);
      return stmtGetWalletLedger.all(walletId, safeLimit);
    },
    exportWalletCsv(walletId) {
      const wallet = stmtGetWallet.get(walletId);
      if (!wallet) {
        throw new LedgerError(404, 'WALLET_NOT_FOUND', `Wallet '${walletId}' was not found.`);
      }
      const rows = stmtGetWalletLedger.all(walletId, 5000);
      const header = [
        'entry_id',
        'transaction_id',
        'timestamp_utc',
        'wallet_id',
        'wallet_type',
        'counterparty_id',
        'counterparty_name',
        'counterparty_type',
        'tx_type',
        'direction',
        'amount_paise',
        'amount_inr',
        'balance_after_paise',
        'balance_after_inr',
        'idempotency_key',
        'reference_note',
      ];

      const lines = [header.join(',')];
      for (const row of rows) {
        const signedAmountPaise = row.direction === 'DEBIT' ? -row.amount_paise : row.amount_paise;
        lines.push(
          [
            row.entry_id,
            row.transaction_id,
            row.created_at,
            row.wallet_id,
            wallet.wallet_type,
            row.counterparty_wallet_id,
            row.counterparty_name,
            row.counterparty_type,
            row.tx_type,
            row.direction,
            signedAmountPaise,
            formatPaisePlain(signedAmountPaise),
            row.balance_after_paise,
            formatPaisePlain(row.balance_after_paise),
            row.idempotency_key,
            row.reference_note,
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }

      return {
        filename: `ledgerpay-${wallet.id}-statement.csv`,
        csv: lines.join('\r\n') + '\r\n',
      };
    },
    executeTopup(params) {
      return executeTopupTx.immediate(params);
    },
    executeTransfer(params) {
      return executeTransferTx.immediate(params);
    },
    getReconciliation() {
      const walletAgg = stmtReconcileWallets.get();
      const ledgerAgg = stmtReconcileLedger.get();
      const txAgg = stmtTransactionCount.get();
      const walletSumPaise = walletAgg.total_balance_paise;
      const totalDebitsPaise = ledgerAgg.total_debits_paise;
      const totalCreditsPaise = ledgerAgg.total_credits_paise;
      const ledgerDeltaPaise = totalCreditsPaise - totalDebitsPaise;
      const balanced = walletSumPaise === 0 && ledgerDeltaPaise === 0;

      return {
        reconciled: balanced,
        checked_at: new Date().toISOString(),
        wallet_balance_sum_paise: walletSumPaise,
        total_debits_paise: totalDebitsPaise,
        total_credits_paise: totalCreditsPaise,
        ledger_delta_paise: ledgerDeltaPaise,
        wallet_count: walletAgg.wallet_count,
        transaction_count: txAgg.transaction_count,
        ledger_entry_count: ledgerAgg.entry_count,
        wallets: stmtListAllWallets.all().map((w) => ({
          id: w.id,
          name: w.name,
          wallet_type: w.wallet_type,
          is_system: Boolean(w.is_system),
          balance_paise: w.balance_paise,
        })),
      };
    },
    close() {
      db.close();
    },
  };
}
