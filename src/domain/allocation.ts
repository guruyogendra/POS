import { assertInteger } from './decimal'
import { compareIsoDates, type IsoDate } from './dates'
import { assert } from './errors'
import type { Paise } from './money'

export interface OpenItem {
  id: string
  /** Invoice date / document date. */
  date: IsoDate
  dueDate: IsoDate
  outstandingPaise: Paise
}

export interface Allocation {
  itemId: string
  amountPaise: Paise
}

export interface AllocationResult {
  allocations: Allocation[]
  /** Amount left over (customer advance / on-account credit). */
  unallocatedPaise: Paise
}

/**
 * Allocates a payment to open items, oldest due date first (then document date, then id).
 * Default strategy documented in BUSINESS_ASSUMPTIONS.md. Never over-allocates an item.
 */
export function allocatePaymentOldestFirst(amountPaise: Paise, items: OpenItem[]): AllocationResult {
  assertInteger(amountPaise, 'amount')
  assert(amountPaise > 0, 'AMOUNT_NOT_POSITIVE', 'Payment amount must be greater than zero')
  const ordered = items
    .filter((i) => i.outstandingPaise > 0)
    .sort(
      (a, b) =>
        compareIsoDates(a.dueDate, b.dueDate) || compareIsoDates(a.date, b.date) || a.id.localeCompare(b.id),
    )
  let remaining = amountPaise
  const allocations: Allocation[] = []
  for (const item of ordered) {
    if (remaining === 0) break
    const amount = Math.min(remaining, item.outstandingPaise)
    allocations.push({ itemId: item.id, amountPaise: amount })
    remaining -= amount
  }
  return { allocations, unallocatedPaise: remaining }
}

/** Validates a manual allocation chosen by the user. */
export function validateManualAllocation(amountPaise: Paise, items: OpenItem[], allocations: Allocation[]): void {
  const byId = new Map(items.map((i) => [i.id, i]))
  let total = 0
  for (const a of allocations) {
    assertInteger(a.amountPaise, 'allocation')
    assert(a.amountPaise > 0, 'AMOUNT_NOT_POSITIVE', 'Allocated amounts must be greater than zero')
    const item = byId.get(a.itemId)
    assert(item, 'UNKNOWN_ITEM', `Unknown open item ${a.itemId}`)
    assert(a.amountPaise <= item.outstandingPaise, 'OVER_ALLOCATION', 'Allocation exceeds the outstanding amount')
    total += a.amountPaise
  }
  assert(total <= amountPaise, 'OVER_ALLOCATION', 'Allocations exceed the payment amount')
}
