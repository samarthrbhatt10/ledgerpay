import { useEffect } from 'react';
import { X, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { formatLedgerTimestamp, formatPaise } from '../lib/ledgerMath';
import type { ReconciliationReport } from './types';

interface ReconcileModalProps {
  open: boolean;
  report: ReconciliationReport | null;
  onRefresh: () => void;
  onClose: () => void;
}

export function ReconcileModal({
  open,
  report,
  onRefresh,
  onClose,
}: ReconcileModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !report) {
    return null;
  }

  const { date, time } = formatLedgerTimestamp(report.checked_at);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reconcile-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-lg rounded-[6px] border border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-center gap-2">
            {report.reconciled ? (
              <CheckCircle2 className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 text-[#B91C1C]" aria-hidden="true" />
            )}
            <h2 id="reconcile-title" className="text-[14px] font-semibold text-[#111827]">
              Global Reconciliation Report
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reconciliation dialog"
            className="inline-flex h-7 w-7 items-center justify-center rounded-[4px] text-[#6B7280] hover:bg-[#F7F8FA] hover:text-[#111827] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[4px] border border-[#E5E7EB] bg-[#F7F8FA] p-3">
              <p className="text-[11px] font-medium text-[#6B7280]">SUM(balance_paise)</p>
              <p
                className={`mt-1 font-mono text-[16px] font-semibold tabular-nums ${
                  report.wallet_balance_sum_paise === 0 ? 'text-[#047857]' : 'text-[#B91C1C]'
                }`}
              >
                {report.wallet_balance_sum_paise} paise
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#6B7280] tabular-nums">
                {formatPaise(report.wallet_balance_sum_paise)}
              </p>
            </div>

            <div className="rounded-[4px] border border-[#E5E7EB] bg-[#F7F8FA] p-3">
              <p className="text-[11px] font-medium text-[#6B7280]">Credits − Debits (Δ)</p>
              <p
                className={`mt-1 font-mono text-[16px] font-semibold tabular-nums ${
                  report.ledger_delta_paise === 0 ? 'text-[#047857]' : 'text-[#B91C1C]'
                }`}
              >
                {report.ledger_delta_paise} paise
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#6B7280] tabular-nums">
                {formatPaise(report.ledger_delta_paise)}
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#E5E7EB] rounded-[4px] border border-[#E5E7EB] text-[12px]">
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-[#6B7280]">Total Debits</span>
              <span className="font-mono text-[#111827] tabular-nums">
                {formatPaise(report.total_debits_paise)} ({report.total_debits_paise.toLocaleString('en-IN')} paise)
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-[#6B7280]">Total Credits</span>
              <span className="font-mono text-[#111827] tabular-nums">
                {formatPaise(report.total_credits_paise)} ({report.total_credits_paise.toLocaleString('en-IN')} paise)
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-[#6B7280]">Transactions / Ledger Entries</span>
              <span className="font-mono text-[#111827] tabular-nums">
                {report.transaction_count} / {report.ledger_entry_count}
              </span>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-[12px] font-medium text-[#6B7280]">
              All Wallets (including system settlement)
            </h3>
            <div className="overflow-x-auto rounded-[4px] border border-[#E5E7EB]">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-[11px] font-medium text-[#6B7280]">
                    <th className="px-3 py-2">Wallet</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {report.wallets.map((w) => (
                    <tr key={w.id}>
                      <td className="px-3 py-2">
                        <span className="font-medium text-[#111827]">{w.name}</span>
                        <span className="ml-2 font-mono text-[11px] text-[#6B7280]">
                          {w.id}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-[#6B7280]">
                        {w.wallet_type}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums ${
                          w.balance_paise < 0 ? 'text-[#B91C1C]' : 'text-[#111827]'
                        }`}
                      >
                        {formatPaise(w.balance_paise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[#E5E7EB] bg-[#F7F8FA] px-5 py-3">
          <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
            Checked {date} {time}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#111827] hover:border-[#111827] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#6B7280]" aria-hidden="true" />
            <span>Re-verify</span>
          </button>
        </div>
      </div>
    </div>
  );
}
