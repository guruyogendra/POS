import { compareIsoDates, type IsoDate } from './dates'
import type { Paise } from './money'

export type LedgerEntryType = 'opening_balance' | 'invoice' | 'payment' | 'interest' | 'credit_note' | 'adjustment'

export interface LedgerEntry {
  id: string
  date: IsoDate
  type: LedgerEntryType
  description: string
  debitPaise: Paise
  creditPaise: Paise
  /** Insertion order tie-breaker for same-day entries. */
  sequence: number
}

export interface LedgerRow extends LedgerEntry {
  /** Positive = customer owes the business. */
  balancePaise: Paise
}

/** Orders entries by date and sequence and computes the running balance. */
export function buildLedger(entries: LedgerEntry[], openingBalancePaise: Paise = 0): LedgerRow[] {
  const sorted = [...entries].sort((a, b) => compareIsoDates(a.date, b.date) || a.sequence - b.sequence)
  let balance = openingBalancePaise
  return sorted.map((e) => {
    balance += e.debitPaise - e.creditPaise
    return { ...e, balancePaise: balance }
  })
}

export function ledgerBalance(entries: Pick<LedgerEntry, 'debitPaise' | 'creditPaise'>[]): Paise {
  return entries.reduce((s, e) => s + e.debitPaise - e.creditPaise, 0)
}
