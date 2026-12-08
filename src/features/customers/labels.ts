import type { CustomerType, LedgerEntryType, PaymentEvidence, PaymentMethod, PaymentStatus } from '@/data/models'

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = { retail: 'Retail', wholesale: 'Wholesale' }

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  card: 'Card',
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending_verification: 'Pending verification',
  confirmed: 'Confirmed',
  rejected: 'Rejected',
}

export const PAYMENT_EVIDENCE_LABELS: Record<PaymentEvidence, string> = {
  cashier_attested: 'Cash (cashier-attested)',
  gateway_webhook: 'Payment gateway',
  bank_statement: 'Bank statement (UPI / NEFT / IMPS credit)',
  cheque_cleared: 'Cheque cleared',
  card_settlement: 'Card settlement report',
}

/** Evidence a person may select when verifying manually (gateway/cash are system-only). */
export const MANUAL_EVIDENCE: PaymentEvidence[] = ['bank_statement', 'cheque_cleared', 'card_settlement']

/** Suggested evidence for a method (the verifier can change it). */
export function suggestedEvidence(method: PaymentMethod): PaymentEvidence {
  if (method === 'cheque') return 'cheque_cleared'
  if (method === 'card') return 'card_settlement'
  return 'bank_statement'
}

export const LEDGER_TYPE_LABELS: Record<LedgerEntryType, string> = {
  opening_balance: 'Opening balance',
  invoice: 'Invoice',
  payment: 'Payment',
  interest: 'Interest',
  credit_note: 'Credit note',
  adjustment: 'Adjustment',
}
