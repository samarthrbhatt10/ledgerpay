import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createLedgerStore, LedgerError } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createApp(options: { dbPath?: string } = {}) {
  const store = createLedgerStore(options.dbPath);
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Malformed JSON guard
  app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && err.type === 'entity.parse.failed') {
      res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Request body must be valid JSON.',
        },
      });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/wallets', (_req, res) => {
    res.json({ wallets: store.listWallets() });
  });

  app.get('/api/wallets/:id', (req, res, next) => {
    try {
      const wallet = store.getWallet(req.params.id);
      if (!wallet) {
        throw new LedgerError(404, 'WALLET_NOT_FOUND', `Wallet '${req.params.id}' was not found.`);
      }
      res.json({ wallet });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/wallets/:id/ledger', (req, res, next) => {
    try {
      const limitParam = req.query.limit ? Number.parseInt(String(req.query.limit), 10) : 200;
      const entries = store.getWalletLedger(req.params.id, limitParam);
      res.json({ wallet_id: req.params.id, entries });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/wallets/:id/export.csv', (req, res, next) => {
    try {
      const { filename, csv } = store.exportWalletCsv(req.params.id);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/wallet/topup', (req, res, next) => {
    const started = performance.now();
    try {
      const idempotencyKey = req.header('Idempotency-Key');
      const result = store.executeTopup({
        idempotencyKey,
        wallet_id: req.body?.wallet_id,
        amount_paise: req.body?.amount_paise,
        reference_note: req.body?.reference_note,
      });

      const latencyMs = Number((performance.now() - started).toFixed(2));
      res.setHeader('X-Idempotency-Replayed', result.replayed ? 'true' : 'false');
      res.setHeader('X-Response-Time-Ms', String(latencyMs));
      res.status(result.statusCode).json({
        ...result.body,
        replayed: result.replayed,
        latency_ms: latencyMs,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/wallet/transfer', (req, res, next) => {
    const started = performance.now();
    try {
      const idempotencyKey = req.header('Idempotency-Key');
      const result = store.executeTransfer({
        idempotencyKey,
        from_wallet_id: req.body?.from_wallet_id,
        to_wallet_id: req.body?.to_wallet_id,
        amount_paise: req.body?.amount_paise,
        reference_note: req.body?.reference_note,
      });

      const latencyMs = Number((performance.now() - started).toFixed(2));
      res.setHeader('X-Idempotency-Replayed', result.replayed ? 'true' : 'false');
      res.setHeader('X-Response-Time-Ms', String(latencyMs));
      res.status(result.statusCode).json({
        ...result.body,
        replayed: result.replayed,
        latency_ms: latencyMs,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/reconcile', (_req, res, next) => {
    try {
      res.json(store.getReconciliation());
    } catch (err) {
      next(err);
    }
  });

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found.',
      },
    });
  });

  // Structured error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof LedgerError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
        },
      });
      return;
    }

    const sqliteErr = err as { code?: string; message?: string };
    if (sqliteErr?.code === 'SQLITE_CONSTRAINT_CHECK') {
      res.status(422).json({
        error: {
          code: 'INSUFFICIENT_FUNDS',
          message: 'Transaction violates wallet balance constraint.',
        },
      });
      return;
    }

    console.error('Unhandled LedgerPay server error:', err);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
      },
    });
  });

  return { app, store };
}

async function startServer() {
  const port = Number.parseInt(process.env.PORT || '3000', 10);
  const { app, store } = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`LedgerPay server listening on http://localhost:${port}`);
  });

  const shutdown = () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start LedgerPay server:', err);
    process.exit(1);
  });
}
