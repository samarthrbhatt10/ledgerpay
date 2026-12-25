export type WalletType = 'SYSTEM' | 'PERSONAL' | 'MERCHANT';
export type TxType = 'TOPUP' | 'TRANSFER' | 'MERCHANT_PAY';
export type LedgerDirection = 'DEBIT' | 'CREDIT';

export interface Wallet {
  id: string;
  name: string;
  wallet_type: WalletType;
  currency: string;
  is_system: boolean;
  balance_paise: number;
  created_at: string;
  entry_count?: number;
}

export interface LedgerEntry {
  entry_id: number;
  transaction_id: string;
  wallet_id: string;
  counterparty_wallet_id: string;
  counterparty_name: string;
  counterparty_type: WalletType;
  tx_type: TxType;
  direction: LedgerDirection;
  amount_paise: number;
  balance_after_paise: number;
  reference_note: string;
  idempotency_key: string;
  created_at: string;
}

export interface ReconciliationWallet {
  id: string;
  name: string;
  wallet_type: WalletType;
  is_system: boolean;
  balance_paise: number;
}

export interface ReconciliationReport {
  reconciled: boolean;
  checked_at: string;
  wallet_balance_sum_paise: number;
  total_debits_paise: number;
  total_credits_paise: number;
  ledger_delta_paise: number;
  wallet_count: number;
  transaction_count: number;
  ledger_entry_count: number;
  wallets: ReconciliationWallet[];
}

export interface LastRequestPayload {
  endpoint: '/api/wallet/transfer' | '/api/wallet/topup';
  idempotencyKey: string;
  body:
    | {
        from_wallet_id: string;
        to_wallet_id: string;
        amount_paise: number;
        reference_note: string;
      }
    | {
        wallet_id: string;
        amount_paise: number;
        reference_note: string;
      };
  label: string;
}

export interface ApiResponseStatus {
  httpStatus: number;
  ok: boolean;
  replayed: boolean;
  latencyMs: number;
  action: 'TRANSFER' | 'TOPUP' | 'MERCHANT_PAY' | 'REQUEST';
  idempotencyKey: string;
  transactionId?: string;
  errorCode?: string;
  message: string;
}
