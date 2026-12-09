import { describe, expect, it } from 'vitest'

import type { BusinessSettings } from '@/data/models'
import { gstinCheckChar } from '@/domain/gst'

import { fromFormValues, previewInvoiceNumber, settingsSchema, toFormValues } from './settings-schema'

const base: BusinessSettings = {
  legalName: null,
  tradeName: null,
  gstin: null,
  pan: null,
  addressLine1: null,
  addressLine2: null,
  city: null,
  stateName: null,
  stateCode: null,
  pincode: null,
  phone: null,
  email: null,
  currencyCode: 'INR',
  financialYearStartMonth: 4,
  defaultCreditDays: 90,
  overdueInterestRatePercent: 18,
  interestGraceDays: 0,
  blockCreditWhenOverdue: false,
  pricesIncludeTax: false,
  roundOffInvoiceTotal: true,
  invoicePrefix: 'INV',
  invoiceNumberPadding: 5,
  invoiceIncludeFinancialYear: true,
  invoiceSeparator: '/',
  invoiceTerms: null,
  remnantThresholdMeters: null,
  replenishmentDayOfMonth: null,
}

describe('settings form schema', () => {
  it('round-trips the database defaults', () => {
    const parsed = settingsSchema.parse(toFormValues(base))
    expect(fromFormValues(parsed)).toEqual(base)
  })

  it('rejects invoice formats longer than 16 characters', () => {
    const r = settingsSchema.safeParse({ ...toFormValues(base), invoicePrefix: 'ABCDEFGH', invoiceNumberPadding: 5 })
    expect(r.success).toBe(false)
    expect(r.error?.issues[0]?.message).toMatch(/16/)
  })

  it('validates GSTIN checksum and consistency with the state code (synthetic GSTIN)', () => {
    const body = '29ABCDE1234F1Z'
    const gstin = body + gstinCheckChar(body)
    expect(settingsSchema.safeParse({ ...toFormValues(base), gstin, stateCode: '29' }).success).toBe(true)
    const mismatch = settingsSchema.safeParse({ ...toFormValues(base), gstin, stateCode: '33' })
    expect(mismatch.error?.issues.some((i) => i.path[0] === 'stateCode')).toBe(true)
    expect(settingsSchema.safeParse({ ...toFormValues(base), gstin: body + 'Q' === gstin ? body + 'R' : body + 'Q' }).success).toBe(false)
  })

  it('converts optional numbers and validates ranges', () => {
    const parsed = settingsSchema.parse({ ...toFormValues(base), remnantThresholdMeters: '2.5', defaultCreditDays: '30' })
    expect(fromFormValues(parsed)).toMatchObject({ remnantThresholdMeters: 2.5, defaultCreditDays: 30 })
    expect(settingsSchema.safeParse({ ...toFormValues(base), overdueInterestRatePercent: '101' }).success).toBe(false)
    expect(settingsSchema.safeParse({ ...toFormValues(base), overdueInterestRatePercent: '18.125' }).success).toBe(false)
    expect(settingsSchema.safeParse({ ...toFormValues(base), defaultCreditDays: '1.5' }).success).toBe(false)
    expect(settingsSchema.safeParse({ ...toFormValues(base), remnantThresholdMeters: '0' }).success).toBe(false)
  })

  it('previews the next invoice number', () => {
    expect(previewInvoiceNumber(toFormValues(base), '2026-12-09')).toBe('INV/26-27/00001')
    expect(previewInvoiceNumber({ ...toFormValues(base), invoiceIncludeFinancialYear: false }, '2026-12-09')).toBe('INV/00001')
    expect(previewInvoiceNumber({ ...toFormValues(base), financialYearStartMonth: 1 }, '2026-12-09')).toBe('INV/2026/00001')
  })
})
