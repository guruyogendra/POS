import type { Payment } from '@/data/models'
import { rupeesToPaise } from '@/domain/money'

export type ReceiptStatus = 'PAID' | 'PAYMENT PENDING VERIFICATION' | 'BALANCE DUE' | 'CREDIT — BALANCE DUE' | 'CANCELLED'

export interface ReceiptSummary {
  status: ReceiptStatus
  /** Confirmed (verified) payments applied to the invoice. */
  paidPaise: number
  /** Recorded but not yet verified (never counted as paid). */
  pendingPaise: number
  /** Still owed after confirmed payments (pending ones are NOT deducted). */
  outstandingPaise: number
  /** Total cash handed back as change (cash receipts only). */
  changePaise: number
}

/**
 * Receipt status from the SERVER's confirmed balance plus the invoice's payment rows.
 * A receipt says PAID only when the confirmed outstanding is zero — a pending UPI payment
 * (QR shown, customer says paid, screenshot…) can never produce a "paid" receipt.
 */
export function summarizeReceipt(input: {
  cancelled: boolean
  isCreditSale: boolean
  /** From invoice_balances (confirmed allocations only). */
  outstandingRupees: number
  grandTotalRupees: number
  payments: Pick<Payment, 'status' | 'amount' | 'changeReturned'>[]
}): ReceiptSummary {
  const live = input.payments.filter((p) => p.status !== 'rejected')
  const pendingPaise = live.filter((p) => p.status === 'pending_verification').reduce((s, p) => s + rupeesToPaise(p.amount), 0)
  const outstandingPaise = Math.max(rupeesToPaise(input.outstandingRupees), 0)
  const paidPaise = Math.max(rupeesToPaise(input.grandTotalRupees) - outstandingPaise, 0)
  const changePaise = live.filter((p) => p.status === 'confirmed').reduce((s, p) => s + (p.changeReturned ? rupeesToPaise(p.changeReturned) : 0), 0)
  let status: ReceiptStatus
  if (input.cancelled) status = 'CANCELLED'
  else if (outstandingPaise === 0) status = 'PAID'
  else if (pendingPaise > 0) status = 'PAYMENT PENDING VERIFICATION'
  else status = input.isCreditSale ? 'CREDIT — BALANCE DUE' : 'BALANCE DUE'
  return { status, paidPaise, pendingPaise, outstandingPaise, changePaise }
}
