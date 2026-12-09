import { describe, expect, it } from 'vitest'

import { gstinCheckChar } from '@/domain/gst'

import { gstIdentityIssues, gstinFeedback, GSTIN_OK_MESSAGE, panFromGstin } from './gst-identity'
import { rateError, validateNewTaxRate, validateRateChange, validateTaxRateEdit } from './tax-rate-schema'

const TODAY = '2026-12-09'

describe('GST rate validation', () => {
  it('accepts 0–100 with at most 2 decimals and rejects everything else', () => {
    for (const ok of ['0', '7', '12.5', '99.99', '100']) expect(rateError(ok)).toBeNull()
    for (const bad of ['', ' ', '-1', '100.01', '101', '1.234', 'abc', '1e2']) expect(rateError(bad)).not.toBeNull()
  })

  it('requires a name and rate for a new rate', () => {
    expect(validateNewTaxRate({ name: '', rate: '' })).toEqual({ name: expect.any(String), rate: expect.any(String) })
    expect(validateNewTaxRate({ name: 'My rate', rate: '3' })).toEqual({})
    expect(validateTaxRateEdit({ name: '  ' }).name).toBeDefined()
  })

  it('allows today or a future effective date, never a past one', () => {
    const base = { rate: '3', note: 'Accountant advice' }
    expect(validateRateChange({ ...base, effectiveFrom: TODAY }, TODAY)).toEqual({})
    expect(validateRateChange({ ...base, effectiveFrom: '2027-01-01' }, TODAY)).toEqual({})
    expect(validateRateChange({ ...base, effectiveFrom: '2026-12-08' }, TODAY).effectiveFrom).toMatch(/backdated/)
    expect(validateRateChange({ ...base, effectiveFrom: '' }, TODAY).effectiveFrom).toBeDefined()
  })

  it('requires a reason', () => {
    expect(validateRateChange({ rate: '3', effectiveFrom: TODAY, note: '  ' }, TODAY).note).toBeDefined()
    expect(validateRateChange({ rate: '3', effectiveFrom: TODAY, note: 'x'.repeat(501) }, TODAY).note).toMatch(/500/)
  })
})

describe('GSTIN identity checks (synthetic GSTIN)', () => {
  const body = '29ABCDE1234F1Z'
  const gstin = body + gstinCheckChar(body)

  it('gives live feedback that never claims portal verification', () => {
    expect(gstinFeedback('')).toBeNull()
    expect(gstinFeedback('29ABC')).toEqual({ ok: false, message: '5 of 15 characters' })
    expect(gstinFeedback(gstin.toLowerCase())).toEqual({ ok: true, message: GSTIN_OK_MESSAGE })
    expect(GSTIN_OK_MESSAGE).toMatch(/not verified with the GST portal/)
    const wrong = body + (gstin.endsWith('A') ? 'B' : 'A')
    expect(gstinFeedback(wrong)?.ok).toBe(false)
  })

  it('checks state code and PAN against the GSTIN', () => {
    expect(panFromGstin(gstin)).toBe('ABCDE1234F')
    expect(gstIdentityIssues({ gstin, pan: 'ABCDE1234F', stateCode: '29' })).toEqual([])
    expect(gstIdentityIssues({ gstin, pan: '', stateCode: '' })).toEqual([])
    expect(gstIdentityIssues({ gstin, pan: 'ABCDE9999F', stateCode: '33' }).map((i) => i.path)).toEqual(['stateCode', 'pan'])
    // No GSTIN: nothing to compare against
    expect(gstIdentityIssues({ gstin: '', pan: 'ABCDE9999F', stateCode: '33' })).toEqual([])
  })
})
