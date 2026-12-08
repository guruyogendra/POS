/**
 * Pure helpers for the customers / credit / payments screens. All arithmetic
 * is done in integer paise via the domain layer; the server (SQL functions)
 * remains the authority — these values are previews/estimates for display.
 */
import { allocatePaymentOldestFirst, type OpenItem } from '@/domain/allocation'
import { agingBucket, computeOverdueInterest, daysOverdue, resolveCreditPolicy, type AgingBucket, type CreditPolicy } from '@/domain/credit'
import type { IsoDate } from '@/domain/dates'
import { buildLedger, type LedgerRow } from '@/domain/ledger'
import { percentToBp, rupeesToPaise, type Paise } from '@/domain/money'
import type { AllocationRecord, BusinessSettings, Customer, InvoiceSummary, LedgerEntryRecord } from '@/data/models'

export type CreditDefaults = Pick<BusinessSettings, 'defaultCreditDays' | 'overdueInterestRatePercent' | 'interestGraceDays'>

export function defaultCreditPolicy(settings: CreditDefaults): CreditPolicy {
  return resolveCreditPolicy({
    creditDays: settings.defaultCreditDays,
    annualInterestBp: percentToBp(settings.overdueInterestRatePercent),
    graceDays: settings.interestGraceDays,
  })
}

export interface EffectiveTerms {
  policy: CreditPolicy
  creditDaysLabel: string
  interestLabel: string
  graceLabel: string
}

/** Effective credit terms for a customer: overrides on top of business defaults. */
export function effectiveCustomerTerms(
  settings: CreditDefaults,
  customer: Pick<Customer, 'creditDays' | 'interestRatePercent'>,
): EffectiveTerms {
  const policy = resolveCreditPolicy(defaultCreditPolicy(settings), {
    creditDays: customer.creditDays,
    annualInterestBp: customer.interestRatePercent === null ? null : percentToBp(customer.interestRatePercent),
  })
  const daysSource = customer.creditDays === null ? 'default' : 'customer override'
  const rateSource = customer.interestRatePercent === null ? 'default' : 'customer override'
  const pct = customer.interestRatePercent ?? settings.overdueInterestRatePercent
  return {
    policy,
    creditDaysLabel: `${policy.creditDays} days (${daysSource})`,
    interestLabel: `${formatRate(pct)}% p.a. (${rateSource})`,
    graceLabel: `${policy.graceDays} day${policy.graceDays === 1 ? '' : 's'}`,
  }
}

function formatRate(pct: number): string {
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(2)
}

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------
export function toLedgerRows(records: LedgerEntryRecord[]): LedgerRow[] {
  return buildLedger(
    records.map((r) => ({
      id: String(r.id),
      date: r.date,
      type: r.type,
      description: r.description,
      debitPaise: rupeesToPaise(r.debit),
      creditPaise: rupeesToPaise(r.credit),
      sequence: r.id,
    })),
  )
}

// ---------------------------------------------------------------------------
// Receivables (open invoices) with aging and interest estimate
// ---------------------------------------------------------------------------
export interface ReceivableRow {
  invoice: InvoiceSummary
  outstandingPaise: Paise
  daysOverdue: number
  bucket: AgingBucket
  /** Annual rate used for the estimate (invoice rate, else business default). */
  ratePercent: number
  /** Overdue interest accrued as of `asOf` (client-side estimate, not posted). */
  interestPaise: Paise
}

export function isOpenInvoice(i: InvoiceSummary): boolean {
  return i.status === 'issued' && i.outstanding > 0
}

/**
 * Builds receivable rows for open invoices. Interest mirrors the server's
 * `app.invoice_interest`: simple interest Actual/365 on grand total minus
 * allocated payments (from their payment date), starting after due date + grace days.
 */
export function buildReceivableRows(params: {
  invoices: InvoiceSummary[]
  allocations: AllocationRecord[]
  /** Interest rate stored on each invoice (null/missing = business default). */
  invoiceRates: Record<string, number | null | undefined>
  settings: CreditDefaults
  asOf: IsoDate
}): ReceivableRow[] {
  const { invoices, allocations, invoiceRates, settings, asOf } = params
  const byInvoice = new Map<string, AllocationRecord[]>()
  for (const a of allocations) {
    const list = byInvoice.get(a.invoiceId) ?? []
    list.push(a)
    byInvoice.set(a.invoiceId, list)
  }
  return invoices.filter(isOpenInvoice).map((invoice) => {
    const ratePercent = invoiceRates[invoice.id] ?? settings.overdueInterestRatePercent
    let interestPaise = 0
    if (invoice.isCreditSale && invoice.dueDate && ratePercent > 0) {
      interestPaise = computeOverdueInterest({
        amountPaise: rupeesToPaise(invoice.grandTotal),
        dueDate: invoice.dueDate,
        payments: (byInvoice.get(invoice.id) ?? []).map((a) => ({ date: a.paymentDate, amountPaise: rupeesToPaise(a.amount) })),
        asOf,
        policy: { annualInterestBp: percentToBp(ratePercent), graceDays: settings.interestGraceDays },
      }).interestPaise
    }
    return {
      invoice,
      outstandingPaise: rupeesToPaise(invoice.outstanding),
      daysOverdue: invoice.dueDate ? daysOverdue(invoice.dueDate, asOf) : 0,
      bucket: invoice.dueDate ? agingBucket(invoice.dueDate, asOf) : 'not_due',
      ratePercent,
      interestPaise,
    }
  })
}

export const AGING_BUCKETS: { key: AgingBucket; label: string }[] = [
  { key: 'not_due', label: 'Not yet due' },
  { key: '1_30', label: '1–30 days' },
  { key: '31_60', label: '31–60 days' },
  { key: '61_90', label: '61–90 days' },
  { key: 'over_90', label: '90+ days' },
]

export interface ReceivablesSummary {
  buckets: Record<AgingBucket, { count: number; outstandingPaise: Paise }>
  outstandingPaise: Paise
  overduePaise: Paise
  overdueCount: number
  interestPaise: Paise
}

export function summarizeReceivables(rows: ReceivableRow[]): ReceivablesSummary {
  const buckets = Object.fromEntries(AGING_BUCKETS.map((b) => [b.key, { count: 0, outstandingPaise: 0 }])) as ReceivablesSummary['buckets']
  let outstandingPaise = 0
  let overduePaise = 0
  let overdueCount = 0
  let interestPaise = 0
  for (const r of rows) {
    buckets[r.bucket].count += 1
    buckets[r.bucket].outstandingPaise += r.outstandingPaise
    outstandingPaise += r.outstandingPaise
    interestPaise += r.interestPaise
    if (r.daysOverdue > 0) {
      overduePaise += r.outstandingPaise
      overdueCount += 1
    }
  }
  return { buckets, outstandingPaise, overduePaise, overdueCount, interestPaise }
}

// ---------------------------------------------------------------------------
// Payment allocation preview
// ---------------------------------------------------------------------------
export interface AllocationPreviewLine {
  invoiceId: string
  invoiceNumber: string
  amountPaise: Paise
  outstandingBeforePaise: Paise
  outstandingAfterPaise: Paise
}

export interface AllocationPreview {
  lines: AllocationPreviewLine[]
  /** Left on account (advance) after all open invoices are settled. */
  unallocatedPaise: Paise
}

// Server orders open invoices by due date with NULLS FIRST (e.g. unpaid cash bills).
const NO_DUE_DATE_SORTS_FIRST: IsoDate = '1900-01-01'

/**
 * Mirrors the server's `apply_confirmed_payment`: the chosen invoice (if any)
 * is settled first, the remainder goes oldest-due-first across the customer's
 * other open invoices, and anything left stays on account.
 */
export function previewPaymentAllocation(amountPaise: Paise, invoices: InvoiceSummary[], targetInvoiceId?: string | null): AllocationPreview {
  const open = invoices.filter(isOpenInvoice)
  const byId = new Map(open.map((i) => [i.id, i]))
  const lines: AllocationPreviewLine[] = []
  const push = (inv: InvoiceSummary, amount: Paise) => {
    const before = rupeesToPaise(inv.outstanding)
    lines.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      amountPaise: amount,
      outstandingBeforePaise: before,
      outstandingAfterPaise: before - amount,
    })
  }
  if (amountPaise <= 0) return { lines, unallocatedPaise: 0 }

  let remaining = amountPaise
  const target = targetInvoiceId ? byId.get(targetInvoiceId) : undefined
  if (target) {
    const amount = Math.min(remaining, rupeesToPaise(target.outstanding))
    push(target, amount)
    remaining -= amount
  }
  if (remaining > 0) {
    const items: OpenItem[] = open
      .filter((i) => i.id !== target?.id)
      .map((i) => ({ id: i.id, date: i.invoiceDate, dueDate: i.dueDate ?? NO_DUE_DATE_SORTS_FIRST, outstandingPaise: rupeesToPaise(i.outstanding) }))
    const result = allocatePaymentOldestFirst(remaining, items)
    for (const a of result.allocations) push(byId.get(a.itemId)!, a.amountPaise)
    remaining = result.unallocatedPaise
  }
  return { lines, unallocatedPaise: remaining }
}

// ---------------------------------------------------------------------------
// Input parsing
// ---------------------------------------------------------------------------
const MONEY_RE = /^\d{1,12}(\.\d{1,2})?$/

/** Parses a rupee amount typed by the user (≤ 2 dp). Returns paise or null if invalid. */
export function parseRupeesInput(value: string): Paise | null {
  const v = value.trim().replace(/,/g, '')
  if (!MONEY_RE.test(v)) return null
  return rupeesToPaise(v)
}
