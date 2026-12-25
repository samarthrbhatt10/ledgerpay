import { useMemo, useState } from 'react';
import { Download, Search, Copy, Check } from 'lucide-react';
import {
  formatLedgerTimestamp,
  formatPaise,
  truncateKey,
} from '../lib/ledgerMath';
import type { LedgerEntry, TxType, Wallet } from './types';

interface LedgerTableProps {
  wallet: Wallet | null;
  entries: LedgerEntry[];
  loading: boolean;
}

type FilterTab = 'ALL' | TxType;

const FILTER_TABS: Array<{ id: FilterTab; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'TOPUP', label: 'Top-up' },
  { id: 'TRANSFER', label: 'Transfer' },
  { id: 'MERCHANT_PAY', label: 'Merchant Pay' },
];

export function LedgerTable({ wallet, entries, loading }: LedgerTableProps) {
  const [filter, setFilter] = useState<FilterTab>('ALL');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter !== 'ALL' && entry.tx_type !== filter) {
        return false;
      }
      if (!q) {
        return true;
      }
      return (
        entry.counterparty_name.toLowerCase().includes(q) ||
        entry.counterparty_wallet_id.toLowerCase().includes(q) ||
        entry.idempotency_key.toLowerCase().includes(q) ||
        entry.reference_note.toLowerCase().includes(q) ||
        entry.tx_type.toLowerCase().includes(q)
      );
    });
  }, [entries, filter, query]);

  async function copyEntryKey(entry: LedgerEntry) {
    try {
      await navigator.clipboard.writeText(entry.idempotency_key);
      setCopiedId(entry.entry_id);
      window.setTimeout(() => setCopiedId((prev) => (prev === entry.entry_id ? null : prev)), 1400);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  }

  const exportUrl = wallet ? `/api/wallets/${encodeURIComponent(wallet.id)}/export.csv` : '#';

  return (
    <section
      aria-label="Ledger history"
      className="flex flex-col rounded-[6px] border border-[#E5E7EB] bg-white min-w-0"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="text-[14px] font-semibold text-[#111827] whitespace-nowrap">
            Ledger History
          </h2>
          <span className="font-mono text-[12px] text-[#6B7280] tabular-nums whitespace-nowrap">
            {filteredEntries.length} {filteredEntries.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        <a
          href={exportUrl}
          download={wallet ? `ledgerpay-${wallet.id}-statement.csv` : undefined}
          aria-disabled={!wallet}
          className={`inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#111827] hover:border-[#111827] hover:bg-[#F7F8FA] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111827] ${
            !wallet ? 'pointer-events-none opacity-50' : ''
          }`}
        >
          <Download className="h-3.5 w-3.5 text-[#6B7280] shrink-0" aria-hidden="true" />
          <span>Export CSV</span>
        </a>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] bg-[#F7F8FA] px-5 py-2.5">
        <div
          role="tablist"
          aria-label="Filter ledger entries by type"
          className="flex items-center gap-1 overflow-x-auto"
        >
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`h-7 rounded-[4px] px-2.5 text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#111827] border border-[#E5E7EB]'
                    : 'text-[#6B7280] border border-transparent hover:text-[#111827]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-52">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6B7280]"
            aria-hidden="true"
          />
          <label htmlFor="ledger-search" className="sr-only">
            Search ledger entries
          </label>
          <input
            id="ledger-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ledger…"
            className="h-7 w-full rounded-[4px] border border-[#E5E7EB] bg-white pl-8 pr-2.5 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:outline-none transition-colors"
          />
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[#E5E7EB] text-[11px] font-medium text-[#6B7280]">
              <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Time</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Counterparty</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Type</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Idempotency Key</th>
              <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount</th>
              <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Balance After</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB]">
            {loading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={idx}>
                  <td colSpan={6} className="px-5 py-3">
                    <div className="h-4 w-full rounded-[4px] bg-[#F3F4F6] animate-pulse" />
                  </td>
                </tr>
              ))
            ) : filteredEntries.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-12 text-center">
                  <p className="text-[13px] font-medium text-[#111827]">
                    No matching ledger entries
                  </p>
                  <p className="mt-1 text-[12px] text-[#6B7280]">
                    {entries.length === 0
                      ? 'Execute a top-up or transfer to append immutable double-entry records.'
                      : 'Adjust the type filter or search term to inspect other entries.'}
                  </p>
                  {(filter !== 'ALL' || query) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilter('ALL');
                        setQuery('');
                      }}
                      className="mt-3 inline-flex h-8 items-center rounded-[4px] border border-[#E5E7EB] bg-white px-3 text-[12px] font-medium text-[#111827] hover:border-[#111827] cursor-pointer"
                    >
                      Clear filters
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              filteredEntries.map((entry) => {
                const { date, time } = formatLedgerTimestamp(entry.created_at);
                const isCredit = entry.direction === 'CREDIT';
                const signedAmount = isCredit ? entry.amount_paise : -entry.amount_paise;
                const isCopied = copiedId === entry.entry_id;

                return (
                  <tr
                    key={entry.entry_id}
                    className="hover:bg-[#F7F8FA] transition-colors"
                  >
                    <td className="py-2.5 pl-5 pr-3 align-top whitespace-nowrap">
                      <div className="font-mono text-[12px] text-[#111827] tabular-nums leading-tight">
                        {time}
                      </div>
                      <div className="font-mono text-[10px] text-[#6B7280] tabular-nums mt-0.5">
                        {date}
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-top">
                      <div className="text-[13px] font-medium text-[#111827] leading-tight whitespace-nowrap">
                        {entry.counterparty_name}
                      </div>
                      <div className="text-[11px] text-[#6B7280] mt-0.5 truncate max-w-[160px]" title={entry.reference_note}>
                        {entry.reference_note || entry.counterparty_wallet_id}
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      <div className="font-mono text-[11px] font-medium text-[#111827]">
                        {entry.tx_type}
                      </div>
                      <div className="font-mono text-[10px] text-[#6B7280] mt-0.5">
                        {entry.direction}
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-top whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => copyEntryKey(entry)}
                        aria-label={`Copy idempotency key ${truncateKey(entry.idempotency_key)}`}
                        title={entry.idempotency_key}
                        className="inline-flex items-center gap-1 rounded-[4px] font-mono text-[11px] text-[#6B7280] hover:text-[#111827] tabular-nums cursor-pointer"
                      >
                        <span>{truncateKey(entry.idempotency_key, 8, 4)}</span>
                        {isCopied ? (
                          <Check className="h-3 w-3 text-[#047857] shrink-0" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3 opacity-60 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    </td>

                    <td className="px-3 py-2.5 align-top text-right whitespace-nowrap">
                      <span
                        className={`font-mono text-[13px] font-medium tabular-nums ${
                          isCredit ? 'text-[#047857]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {formatPaise(signedAmount, { signed: true })}
                      </span>
                    </td>

                    <td className="py-2.5 pl-3 pr-5 align-top text-right whitespace-nowrap">
                      <span className="font-mono text-[13px] text-[#111827] tabular-nums">
                        {formatPaise(entry.balance_after_paise)}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
