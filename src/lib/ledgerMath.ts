export function formatPaise(
  paise: number,
  options?: { signed?: boolean; currencySymbol?: boolean }
): string {
  const signed = options?.signed ?? false;
  const currencySymbol = options?.currencySymbol ?? true;
  const isNeg = paise < 0;
  const isPos = paise > 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = String(abs % 100).padStart(2, '0');
  const formattedRupees = rupees.toLocaleString('en-IN');
  const symbol = currencySymbol ? '₹' : '';
  const sign = isNeg ? '-' : signed && isPos ? '+' : '';
  return `${sign}${symbol}${formattedRupees}.${rem}`;
}

/**
 * Parses a decimal INR string strictly into integer paise without floating-point arithmetic.
 * Returns null if the string is invalid, negative, zero, or has >2 decimal places.
 */
export function parseInrToPaise(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) {
    return null;
  }
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    return null;
  }
  const rupees = BigInt(match[1]);
  const paisePart = BigInt((match[2] ?? '').padEnd(2, '0'));
  const total = rupees * 100n + paisePart;
  if (total <= 0n || total > BigInt(Number.MAX_SAFE_INTEGER)) {
    return null;
  }
  return Number(total);
}

export function truncateKey(key: string, head = 8, tail = 4): string {
  if (key.length <= head + tail + 3) {
    return key;
  }
  return `${key.slice(0, head)}…${key.slice(-tail)}`;
}

export function formatLedgerTimestamp(isoString: string): { date: string; time: string } {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return { date: '--', time: '--' };
  }
  const time = parsed.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const date = parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  });
  return { date, time };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function formatTxTypeLabel(txType: string): string {
  switch (txType) {
    case 'TOPUP':
      return 'TOPUP';
    case 'MERCHANT_PAY':
      return 'MERCHANT_PAY';
    case 'TRANSFER':
      return 'TRANSFER';
    default:
      return txType;
  }
}
