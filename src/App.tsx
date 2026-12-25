import { useCallback, useEffect, useMemo, useState } from 'react';
import { Header } from './components/Header';
import { BalanceCard } from './components/BalanceCard';
import { TransferForm } from './components/TransferForm';
import { LedgerTable } from './components/LedgerTable';
import { ReconcileModal } from './components/ReconcileModal';
import { formatPaise, generateIdempotencyKey } from './lib/ledgerMath';
import type {
  ApiResponseStatus,
  LastRequestPayload,
  LedgerEntry,
  ReconciliationReport,
  Wallet,
} from './components/types';

export default function App() {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [activeWalletId, setActiveWalletId] = useState<string>('wallet-aarav');
  const [recipientId, setRecipientId] = useState<string>('wallet-chai');
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [reconciliation, setReconciliation] = useState<ReconciliationReport | null>(null);
  const [loadingLedger, setLoadingLedger] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [amountInput, setAmountInput] = useState<string>('250.00');
  const [noteInput, setNoteInput] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const [busy, setBusy] = useState<boolean>(false);
  const [lastRequest, setLastRequest] = useState<LastRequestPayload | null>(null);
  const [lastResponse, setLastResponse] = useState<ApiResponseStatus | null>(null);
  const [reconcileOpen, setReconcileOpen] = useState<boolean>(false);

  const activeWallet = useMemo(
    () => wallets.find((w) => w.id === activeWalletId) ?? wallets[0] ?? null,
    [wallets, activeWalletId]
  );

  const recipients = useMemo(
    () => wallets.filter((w) => w.id !== activeWallet?.id),
    [wallets, activeWallet?.id]
  );

  // Keep recipient valid whenever active wallet switches
  useEffect(() => {
    if (recipients.length === 0) return;
    if (!recipients.some((r) => r.id === recipientId)) {
      const merchant = recipients.find((r) => r.wallet_type === 'MERCHANT');
      setRecipientId((merchant ?? recipients[0]).id);
    }
  }, [recipients, recipientId]);

  const fetchWalletsAndReconcile = useCallback(async () => {
    const [walletsRes, reconcileRes] = await Promise.all([
      fetch('/api/wallets'),
      fetch('/api/reconcile'),
    ]);
    if (!walletsRes.ok || !reconcileRes.ok) {
      throw new Error('Failed to load wallet state from server.');
    }
    const walletsJson = (await walletsRes.json()) as { wallets: Wallet[] };
    const reconcileJson = (await reconcileRes.json()) as ReconciliationReport;
    setWallets(walletsJson.wallets);
    setReconciliation(reconcileJson);
    return walletsJson.wallets;
  }, []);

  const fetchLedger = useCallback(async (walletId: string) => {
    setLoadingLedger(true);
    try {
      const res = await fetch(`/api/wallets/${encodeURIComponent(walletId)}/ledger`);
      if (!res.ok) {
        throw new Error('Failed to load ledger history.');
      }
      const json = (await res.json()) as { entries: LedgerEntry[] };
      setEntries(json.entries);
    } finally {
      setLoadingLedger(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoadError(null);
        const loaded = await fetchWalletsAndReconcile();
        if (cancelled) return;
        const defaultId = loaded.some((w) => w.id === 'wallet-aarav')
          ? 'wallet-aarav'
          : loaded[0]?.id;
        if (defaultId) {
          setActiveWalletId(defaultId);
          await fetchLedger(defaultId);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to reach ledger API.');
          setLoadingLedger(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchWalletsAndReconcile, fetchLedger]);

  async function handleSelectWallet(nextId: string) {
    setActiveWalletId(nextId);
    setLoadError(null);
    try {
      await fetchLedger(nextId);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load wallet ledger.');
    }
  }

  async function sendWriteRequest(payload: LastRequestPayload, isReplay: boolean) {
    setBusy(true);
    const started = performance.now();
    try {
      const res = await fetch(payload.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': payload.idempotencyKey,
        },
        body: JSON.stringify(payload.body),
      });

      const latencyMs = performance.now() - started;
      const replayedHeader = res.headers.get('X-Idempotency-Replayed') === 'true';
      const data = (await res.json()) as {
        transaction?: { id: string; tx_type: 'TOPUP' | 'TRANSFER' | 'MERCHANT_PAY'; amount_paise: number };
        error?: { code: string; message: string };
      };

      if (!res.ok) {
        setLastResponse({
          httpStatus: res.status,
          ok: false,
          replayed: replayedHeader,
          latencyMs,
          action: 'REQUEST',
          idempotencyKey: payload.idempotencyKey,
          errorCode: data.error?.code ?? 'REQUEST_FAILED',
          message: data.error?.message ?? 'Transaction rejected by server.',
        });
        if (!isReplay) {
          setLastRequest(payload);
        }
        return;
      }

      const txType = data.transaction?.tx_type ?? 'TRANSFER';
      const amountText = data.transaction ? formatPaise(data.transaction.amount_paise) : '';
      setLastResponse({
        httpStatus: res.status,
        ok: true,
        replayed: replayedHeader,
        latencyMs,
        action: txType,
        idempotencyKey: payload.idempotencyKey,
        transactionId: data.transaction?.id,
        message: replayedHeader
          ? `Cached ${txType} response returned for ${amountText}. Balances unchanged.`
          : `${txType} of ${amountText} committed as 2 immutable ledger entries.`,
      });

      setLastRequest(payload);
      await fetchWalletsAndReconcile();
      if (activeWallet) {
        await fetchLedger(activeWallet.id);
      }
    } catch (err) {
      const latencyMs = performance.now() - started;
      setLastResponse({
        httpStatus: 0,
        ok: false,
        replayed: false,
        latencyMs,
        action: 'REQUEST',
        idempotencyKey: payload.idempotencyKey,
        errorCode: 'NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Network error communicating with ledger API.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleTopup(amountPaise: number) {
    if (!activeWallet) return;
    const key = generateIdempotencyKey();
    const payload: LastRequestPayload = {
      endpoint: '/api/wallet/topup',
      idempotencyKey: key,
      body: {
        wallet_id: activeWallet.id,
        amount_paise: amountPaise,
        reference_note: `Quick top-up ${formatPaise(amountPaise)}`,
      },
      label: `Top-up ${formatPaise(amountPaise)}`,
    };
    await sendWriteRequest(payload, false);
  }

  async function handleTransfer(amountPaise: number) {
    if (!activeWallet || !recipientId) return;
    const payload: LastRequestPayload = {
      endpoint: '/api/wallet/transfer',
      idempotencyKey,
      body: {
        from_wallet_id: activeWallet.id,
        to_wallet_id: recipientId,
        amount_paise: amountPaise,
        reference_note: noteInput.trim(),
      },
      label: `Transfer ${formatPaise(amountPaise)}`,
    };
    await sendWriteRequest(payload, false);
  }

  async function handleReplayLast() {
    if (!lastRequest) return;
    await sendWriteRequest(lastRequest, true);
  }

  async function handleRefreshReconcile() {
    try {
      await fetchWalletsAndReconcile();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to refresh reconciliation.');
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111827]">
      <Header
        wallets={wallets}
        activeWalletId={activeWallet?.id ?? activeWalletId}
        onSelectWallet={handleSelectWallet}
        reconciliation={reconciliation}
        onOpenReconcile={() => setReconcileOpen(true)}
      />

      <main className="mx-auto max-w-[1120px] px-4 py-4 sm:px-6 sm:py-5">
        {loadError && (
          <div
            role="alert"
            className="mb-4 rounded-[6px] border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#B91C1C]"
          >
            {loadError}
          </div>
        )}

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
          {/* Left Operational Column */}
          <div className="w-full space-y-3.5 lg:w-[380px] lg:shrink-0">
            <BalanceCard
              wallet={activeWallet}
              busy={busy}
              onTopup={handleTopup}
            />

            <TransferForm
              activeWallet={activeWallet}
              recipients={recipients}
              recipientId={recipientId}
              onRecipientChange={setRecipientId}
              amountInput={amountInput}
              onAmountChange={setAmountInput}
              noteInput={noteInput}
              onNoteChange={setNoteInput}
              idempotencyKey={idempotencyKey}
              onRegenerateKey={() => setIdempotencyKey(generateIdempotencyKey())}
              busy={busy}
              onSubmitTransfer={handleTransfer}
              lastRequest={lastRequest}
              onReplayLast={handleReplayLast}
              lastResponse={lastResponse}
            />
          </div>

          {/* Right Fluid Ledger Panel */}
          <div className="min-w-0 flex-1">
            <LedgerTable
              wallet={activeWallet}
              entries={entries}
              loading={loadingLedger}
            />
          </div>
        </div>
      </main>

      <ReconcileModal
        open={reconcileOpen}
        report={reconciliation}
        onRefresh={handleRefreshReconcile}
        onClose={() => setReconcileOpen(false)}
      />
    </div>
  );
}
