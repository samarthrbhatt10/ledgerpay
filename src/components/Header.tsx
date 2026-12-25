import { CheckCircle2, AlertCircle, ChevronDown } from 'lucide-react';
import { formatPaise } from '../lib/ledgerMath';
import type { ReconciliationReport, Wallet } from './types';

interface HeaderProps {
  wallets: Wallet[];
  activeWalletId: string;
  onSelectWallet: (walletId: string) => void;
  reconciliation: ReconciliationReport | null;
  onOpenReconcile: () => void;
}

export function Header({
  wallets,
  activeWalletId,
  onSelectWallet,
  reconciliation,
  onOpenReconcile,
}: HeaderProps) {
  const isReconciled = reconciliation?.reconciled ?? true;
  const deltaPaise = reconciliation
    ? reconciliation.wallet_balance_sum_paise !== 0
      ? reconciliation.wallet_balance_sum_paise
      : reconciliation.ledger_delta_paise
    : 0;

  return (
    <header className="border-b border-[#E5E7EB] bg-white">
      <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-2.5 min-w-0">
          <a
            href="/"
            className="text-[15px] font-semibold tracking-[-0.02em] text-[#111827] whitespace-nowrap shrink-0"
          >
            LedgerPay
          </a>
          <span
            aria-hidden="true"
            className="text-[#E5E7EB] select-none hidden sm:inline"
          >
            /
          </span>
          <span className="font-mono text-[11px] font-medium tracking-[0.04em] text-[#6B7280] bg-[#F7F8FA] border border-[#E5E7EB] rounded-[4px] px-1.5 py-0.5 whitespace-nowrap shrink-0">
            INR
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="relative flex items-center">
            <label htmlFor="account-switcher" className="sr-only">
              Active wallet account
            </label>
            <select
              id="account-switcher"
              value={activeWalletId}
              onChange={(e) => onSelectWallet(e.target.value)}
              className="h-8 appearance-none rounded-[6px] border border-[#E5E7EB] bg-white pl-2.5 pr-8 text-[13px] font-medium text-[#111827] hover:border-[#D1D5DB] focus:border-[#111827] focus:outline-none transition-colors cursor-pointer"
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.wallet_type})
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[#6B7280]"
              aria-hidden="true"
            />
          </div>

          <button
            type="button"
            onClick={onOpenReconcile}
            data-testid="reconcile-status"
            className={`hidden sm:inline-flex h-8 items-center gap-1.5 rounded-[6px] border px-2.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111827] ${
              isReconciled
                ? 'border-[#E5E7EB] bg-white text-[#047857] hover:bg-[#F7F8FA]'
                : 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
            }`}
            title="View double-entry reconciliation breakdown"
          >
            {isReconciled ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{isReconciled ? 'Reconciled:' : 'Mismatch:'}</span>
            <span className="font-mono tabular-nums">
              Δ {formatPaise(deltaPaise)}
            </span>
          </button>
        </div>
      </div>

      {/* Compact mobile reconciliation strip */}
      <div className="sm:hidden border-t border-[#E5E7EB] bg-[#F7F8FA] px-4 py-1.5 flex items-center justify-between">
        <span className="text-[11px] font-medium text-[#6B7280]">Global invariant</span>
        <button
          type="button"
          onClick={onOpenReconcile}
          className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
            isReconciled ? 'text-[#047857]' : 'text-[#B91C1C]'
          }`}
        >
          {isReconciled ? (
            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          <span>{isReconciled ? 'Reconciled:' : 'Mismatch:'}</span>
          <span className="font-mono tabular-nums">Δ {formatPaise(deltaPaise)}</span>
        </button>
      </div>
    </header>
  );
}
