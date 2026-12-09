import { describe, expect, it } from 'vitest'

import { gstinCheckChar } from '@/domain/gst'

import { customerSchema, customerToForm, formToCustomerInput, isRegisteredCustomer } from './customer-schema'

// Synthetic GSTIN built with the checksum function; not a real registration.
const body = '33ABCDE1234F1Z'
const GSTIN = body + gstinCheckChar(body)
const base = { ...customerToForm(null), name: 'Test buyer', customerType: 'wholesale' as const }

describe('customer GST details', () => {
  it('GSTIN is optional (unregistered customers get B2C invoices)', () => {
    const parsed = customerSchema.parse(base)
    const input = formToCustomerInput(parsed, null, false)
    expect(input).toMatchObject({ gstin: null, pan: null, stateCode: null })
    expect(isRegisteredCustomer(input)).toBe(false)
  })

  it('upper-cases the GSTIN and PAN and derives the state from the GSTIN', () => {
    const parsed = customerSchema.parse({ ...base, gstin: GSTIN.toLowerCase(), pan: 'abcde1234f' })
    const input = formToCustomerInput(parsed, null, false)
    expect(input).toMatchObject({ gstin: GSTIN, pan: 'ABCDE1234F', stateCode: '33', stateName: 'Tamil Nadu' })
    expect(isRegisteredCustomer(input)).toBe(true)
  })

  it('rejects a GSTIN with a wrong check character', () => {
    const wrong = body + (GSTIN.endsWith('A') ? 'B' : 'A')
    const r = customerSchema.safeParse({ ...base, gstin: wrong })
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(['gstin'])
  })

  it('requires the state to match the GSTIN state code', () => {
    const r = customerSchema.safeParse({ ...base, gstin: GSTIN, stateCode: '29' })
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(['stateCode'])
    expect(customerSchema.safeParse({ ...base, gstin: GSTIN, stateCode: '33' }).success).toBe(true)
  })

  it('requires the PAN to match GSTIN characters 3–12 when both are given', () => {
    const r = customerSchema.safeParse({ ...base, gstin: GSTIN, pan: 'ABCDE9999F' })
    expect(r.error?.issues.map((i) => i.path[0])).toEqual(['pan'])
    expect(customerSchema.safeParse({ ...base, pan: 'ABCDE9999F' }).success).toBe(true)
    expect(customerSchema.safeParse({ ...base, pan: 'ABC123' }).success).toBe(false)
  })

  it('takes the state name from the GST state list for a chosen code', () => {
    const parsed = customerSchema.parse({ ...base, stateCode: '29', stateName: 'old text' })
    expect(formToCustomerInput(parsed, null, false)).toMatchObject({ stateCode: '29', stateName: 'Karnataka' })
  })
})
