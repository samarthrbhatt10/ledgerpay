import { useState } from 'react';
import { Copy, Check, RefreshCw, RotateCcw, ArrowRight, ChevronDown } from 'lucide-react';
import { parseInrToPaise } from '../lib/ledgerMath';
import type { ApiResponseStatus, LastRequestPayload, Wallet } from './types';

interface TransferFormProps {
  activeWallet: Wallet | null;
  recipients: Wallet[];
  recipientId: string;
  onRecipientChange: (id: string) => void;
  amountInput: string;
  onAmountChange: (val: string) => void;
  noteInput: string;
  onNoteChange: (val: string) => void;
  idempotencyKey: string;
  onRegenerateKey: () => void;
  busy: boolean;
  onSubmitTransfer: (amountPaise: number) => void;
  lastRequest: LastRequestPayload | null;
  onReplayLast: () => void;
  lastResponse: ApiResponseStatus | null;
}

export function TransferForm({
  activeWallet,
  recipients,
  recipientId,
  onRecipientChange,
  amountInput,
  onAmountChange,
  noteInput,
  onNoteChange,
  idempotencyKey,
  onRegenerateKey,
  busy,
  onSubmitTransfer,
  lastRequest,
  onReplayLast,
  lastResponse,
}: TransferFormProps) {
  const [copiedKey, setCopiedKey] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const selectedRecipient = recipients.find((r) => r.id === recipientId) ?? null;
  const isMerchantPay = selectedRecipient?.wallet_type === 'MERCHANT';

  async function handleCopyKey() {
    try {
      await navigator.clipboard.writeText(idempotencyKey);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const paise = parseInrToPaise(amountInput);
    if (paise === null) {
      setValidationError('Enter a valid INR amount greater than 0.00 (max 2 decimals).');
      return;
    }
    if (!recipientId) {
      setValidationError('Select a recipient wallet.');
      return;
    }
    setValidationError(null);
    onSubmitTransfer(paise);
  }

  return (
    <section
      aria-label="Execute transfer"
      className="rounded-[6px] border border-[#E5E7EB] bg-white p-4"
    >
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB]">
        <h2 className="text-[14px] font-semibold text-[#111827]">New Transfer</h2>
        <span className="font-mono text-[11px] text-[#6B7280]">
          {isMerchantPay ? 'MERCHANT_PAY' : 'TRANSFER'}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-3 space-y-2.5" noValidate>
        <div>
          <label
            htmlFor="recipient-select"
            className="mb-1 block text-[12px] font-medium text-[#111827]"
          >
            Recipient
          </label>
          <div className="relative">
            <select
              id="recipient-select"
              value={recipientId}
              onChange={(e) => {
                setValidationError(null);
                onRecipientChange(e.target.value);
              }}
              disabled={!activeWallet || recipients.length === 0}
              className="h-9 w-full appearance-none rounded-[4px] border border-[#E5E7EB] bg-white pl-3 pr-8 text-[13px] text-[#111827] hover:border-[#D1D5DB] focus:border-[#111827] focus:outline-none transition-colors cursor-pointer"
            >
              {recipients.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} — {r.wallet_type}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6B7280]"
              aria-hidden="true"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="amount-inr"
            className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-[#111827]"
          >
            <span>Amount (INR)</span>
            <span className="font-mono text-[11px] font-normal text-[#6B7280]">
              stored as paise
            </span>
          </label>
          <div className="relative">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] text-[#6B7280]"
            >
              ₹
            </span>
            <input
              id="amount-inr"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="250.00"
              value={amountInput}
              onChange={(e) => {
                setValidationError(null);
                onAmountChange(e.target.value);
              }}
              className="h-9 w-full rounded-[4px] border border-[#E5E7EB] bg-white pl-7 pr-3 font-mono text-[13px] text-[#111827] tabular-nums placeholder:text-[#9CA3AF] hover:border-[#D1D5DB] focus:border-[#111827] focus:outline-none transition-colors"
            />
          </div>
          {validationError && (
            <p role="alert" className="mt-1.5 text-[12px] text-[#B91C1C]">
              {validationError}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="reference-note"
            className="mb-1.5 block text-[12px] font-medium text-[#111827]"
          >
            Reference Note
          </label>
          <input
            id="reference-note"
            type="text"
            maxLength={160}
            placeholder="Invoice #104 or chai order"
            value={noteInput}
            onChange={(e) => onNoteChange(e.target.value)}
            className="h-9 w-full rounded-[4px] border border-[#E5E7EB] bg-white px-3 text-[13px] text-[#111827] placeholder:text-[#9CA3AF] hover:border-[#D1D5DB] focus:border-[#111827] focus:outline-none transition-colors"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label
              htmlFor="idempotency-key"
              className="text-[12px] font-medium text-[#111827]"
            >
              Idempotency-Key
            </label>
            <span className="text-[11px] text-[#6B7280]">UUIDv4</span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              id="idempotency-key"
              type="text"
              readOnly
              value={idempotencyKey}
              title={idempotencyKey}
              className="h-8 min-w-0 flex-1 rounded-[4px] border border-[#E5E7EB] bg-[#F7F8FA] px-2 font-mono text-[10px] tracking-[-0.02em] text-[#374151] tabular-nums focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCopyKey}
              aria-label="Copy idempotency key"
              title="Copy Idempotency-Key"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#E5E7EB] bg-white text-[#6B7280] hover:border-[#111827] hover:text-[#111827] transition-colors cursor-pointer"
            >
              {copiedKey ? (
                <Check className="h-3.5 w-3.5 text-[#047857]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={onRegenerateKey}
              aria-label="Generate new idempotency key"
              title="Generate new Idempotency-Key"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#E5E7EB] bg-white text-[#6B7280] hover:border-[#111827] hover:text-[#111827] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-1">
          <button
            type="submit"
            disabled={busy || !activeWallet}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-[4px] bg-[#111827] px-4 text-[13px] font-medium text-white hover:bg-[#1F2937] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111827]"
          >
            <span>{busy ? 'Processing…' : 'Execute Transfer'}</span>
            {!busy && <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
          </button>

          <button
            type="button"
            disabled={busy || !lastRequest}
            onClick={onReplayLast}
            className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-[4px] border border-[#E5E7EB] bg-white px-4 text-[12px] font-medium text-[#111827] hover:border-[#111827] hover:bg-[#F7F8FA] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111827]"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#6B7280] shrink-0" aria-hidden="true" />
            <span>Replay Last Request</span>
          </button>
        </div>
      </form>

      {/* Inline HTTP Response Status Bar */}
      <div
        data-testid="response-status-bar"
        aria-live="polite"
        className="mt-3 rounded-[4px] border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2.5"
      >
        {lastResponse ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                    lastResponse.ok ? 'text-[#047857]' : 'text-[#B91C1C]'
                  }`}
                >
                  HTTP {lastResponse.httpStatus}
                </span>
                <span aria-hidden="true" className="text-[#D1D5DB] shrink-0">
                  ·
                </span>
                <span
                  className="text-[11px] font-medium text-[#111827] truncate"
                  title={lastResponse.errorCode ?? (lastResponse.replayed ? 'Replayed' : 'Executed')}
                >
                  {lastResponse.ok
                    ? lastResponse.replayed
                      ? 'Replayed'
                      : 'Executed'
                    : lastResponse.errorCode ?? 'Error'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-[#6B7280] tabular-nums whitespace-nowrap shrink-0">
                {lastResponse.latencyMs.toFixed(1)} ms
              </span>
            </div>

            <p className="text-[11.5px] text-[#4B5563] leading-snug">
              {lastResponse.message}
            </p>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1 border-t border-[#E5E7EB] font-mono text-[10.5px] text-[#6B7280] tabular-nums">
              <span>
                X-Idempotency-Replayed:{' '}
                <strong
                  className={
                    lastResponse.replayed
                      ? 'font-semibold text-[#111827]'
                      : 'font-normal text-[#6B7280]'
                  }
                >
                  {String(lastResponse.replayed)}
                </strong>
              </span>
              {lastResponse.transactionId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{lastResponse.transactionId}</span>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between text-[12px] text-[#6B7280]">
            <span>No write executed in this session.</span>
            <span className="font-mono text-[11px]">Ready</span>
          </div>
        )}
      </div>
    </section>
  );
}
