import { describe, expect, it } from 'vitest'

import { summarizeReceipt } from './receipt-logic'

const base = { cancelled: false, isCreditSale: false, grandTotalRupees: 450.75 }

describe('receipt payment status', () => {
  it('cash paid in full with ₹49.25 change → PAID', () => {
    expect(summarizeReceipt({ ...base, outstandingRupees: 0, payments: [{ status: 'confirmed', amount: 450.75, changeReturned: 49.25 }] })).toEqual({
      status: 'PAID', paidPaise: 45_075, pendingPaise: 0, outstandingPaise: 0, changePaise: 4_925,
    })
  })

  it('a pending UPI payment never yields a paid receipt', () => {
    const r = summarizeReceipt({ ...base, outstandingRupees: 450.75, payments: [{ status: 'pending_verification', amount: 450.75, changeReturned: null }] })
    expect(r.status).toBe('PAYMENT PENDING VERIFICATION')
    expect(r.paidPaise).toBe(0)
    expect(r.outstandingPaise).toBe(45_075)
  })

  it('part cash + pending UPI: only the cash counts as paid', () => {
    const r = summarizeReceipt({ ...base, outstandingRupees: 250.75, payments: [
      { status: 'confirmed', amount: 200, changeReturned: 0 },
      { status: 'pending_verification', amount: 250.75, changeReturned: null },
    ] })
    expect(r).toMatchObject({ status: 'PAYMENT PENDING VERIFICATION', paidPaise: 20_000, pendingPaise: 25_075, outstandingPaise: 25_075 })
  })

  it('rejected payments are ignored; credit invoices show the balance due', () => {
    expect(summarizeReceipt({ ...base, isCreditSale: true, outstandingRupees: 450.75, payments: [{ status: 'rejected', amount: 450.75, changeReturned: null }] }).status)
      .toBe('CREDIT — BALANCE DUE')
    expect(summarizeReceipt({ ...base, cancelled: true, outstandingRupees: 0, payments: [] }).status).toBe('CANCELLED')
  })
})
