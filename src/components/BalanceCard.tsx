import { Plus } from 'lucide-react';
import { formatPaise } from '../lib/ledgerMath';
import type { Wallet } from './types';

interface BalanceCardProps {
  wallet: Wallet | null;
  busy: boolean;
  onTopup: (amountPaise: number) => void;
}

const TOPUP_PRESETS = [
  { label: '+ ₹500', paise: 50000 },
  { label: '+ ₹1,000', paise: 100000 },
  { label: '+ ₹5,000', paise: 500000 },
];

export function BalanceCard({ wallet, busy, onTopup }: BalanceCardProps) {
  return (
    <section
      aria-label="Available balance"
      className="rounded-[6px] border border-[#E5E7EB] bg-white p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium text-[#6B7280]">Available Balance</p>
          <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[#6B7280]">
            <span className="font-medium text-[#111827]">{wallet?.name ?? 'Loading...'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px]">{wallet?.wallet_type ?? '—'}</span>
          </div>
        </div>
        {wallet && (
          <span
            className="font-mono text-[11px] text-[#6B7280] tabular-nums"
            title="Wallet identifier"
          >
            {wallet.id}
          </span>
        )}
      </div>

      <div
        data-testid="available-balance"
        className="mt-3 font-mono text-[30px] font-semibold leading-none tracking-[-0.03em] text-[#111827] tabular-nums"
      >
        {wallet ? formatPaise(wallet.balance_paise) : '₹—'}
      </div>

      <div className="mt-3.5 border-t border-[#E5E7EB] pt-3">
        <p className="mb-2 text-[11px] font-medium text-[#6B7280]">
          Quick top-up from bank-system
        </p>
        <div className="grid grid-cols-3 gap-2">
          {TOPUP_PRESETS.map((preset) => (
            <button
              key={preset.paise}
              type="button"
              disabled={busy || !wallet}
              onClick={() => onTopup(preset.paise)}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-[4px] border border-[#E5E7EB] bg-white px-2 font-mono text-[12px] font-medium text-[#111827] tabular-nums hover:border-[#111827] hover:bg-[#F7F8FA] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111827]"
            >
              <Plus className="h-3 w-3 text-[#6B7280] shrink-0" aria-hidden="true" />
              <span>{preset.label.replace('+ ', '')}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
