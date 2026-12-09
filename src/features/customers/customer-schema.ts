import { z } from 'zod'

import type { Customer, CustomerInput } from '@/data/models'
import { isValidGstin, stateCodeFromGstin } from '@/domain/gst'
import { stateName as gstStateName } from '@/domain/indian-states'
import { paiseToRupees } from '@/domain/money'
import { GSTIN_INVALID_MESSAGE, gstIdentityIssues, PAN_INVALID_MESSAGE, PAN_RE } from '@/features/settings/gst-identity'

import { parseRupeesInput } from './credit-calc'

const optional = (re: RegExp, error: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === '' || re.test(v), { error })

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const RATE_RE = /^\d{1,3}(\.\d{1,2})?$/

export const customerSchema = z
  .object({
    customerType: z.enum(['retail', 'wholesale']),
    name: z.string().trim().min(1, { error: 'Name is required' }).max(160, { error: 'At most 160 characters' }),
    businessName: z.string().trim().max(200, { error: 'At most 200 characters' }),
    // Optional: customers without a GSTIN are unregistered and get B2C invoices.
    gstin: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => v === '' || isValidGstin(v), { error: GSTIN_INVALID_MESSAGE }),
    pan: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => v === '' || PAN_RE.test(v), { error: PAN_INVALID_MESSAGE }),
    phone: optional(/^[0-9+() -]{6,20}$/, '6–20 characters: digits, spaces, +, -, ( )'),
    email: optional(EMAIL_RE, 'Enter a valid email address'),
    addressLine1: z.string().trim(),
    addressLine2: z.string().trim(),
    city: z.string().trim(),
    stateName: z.string().trim(),
    stateCode: optional(/^[0-9]{2}$/, 'Two-digit GST state code, e.g. 29'),
    pincode: optional(/^[1-9][0-9]{5}$/, 'Six-digit PIN code'),
    notes: z.string().trim().max(2000, { error: 'At most 2000 characters' }),
    isActive: z.boolean(),
    creditAllowed: z.boolean(),
    creditLimit: z
      .string()
      .trim()
      .refine((v) => v === '' || parseRupeesInput(v) !== null, { error: 'Amount ≥ 0 with at most 2 decimals' }),
    creditDays: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d{1,4}$/.test(v) && Number(v) <= 3650), { error: 'Whole days between 0 and 3650' }),
    interestRatePercent: z
      .string()
      .trim()
      .refine((v) => v === '' || (RATE_RE.test(v) && Number(v) <= 100), { error: 'Percent between 0 and 100 (≤ 2 decimals)' }),
  })
  .superRefine((v, ctx) => {
    for (const issue of gstIdentityIssues(v)) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
  })

export type CustomerFormValues = z.input<typeof customerSchema>
export type CustomerFormOutput = z.output<typeof customerSchema>

/** B2B when the customer has a (valid) GSTIN; otherwise B2C. */
export function isRegisteredCustomer(c: Pick<Customer, 'gstin'>): boolean {
  return !!c.gstin && isValidGstin(c.gstin)
}

const s = (v: string | null) => v ?? ''

export function customerToForm(c: Customer | null): CustomerFormValues {
  return {
    customerType: c?.customerType ?? 'retail',
    name: s(c?.name ?? null),
    businessName: s(c?.businessName ?? null),
    gstin: s(c?.gstin ?? null),
    pan: s(c?.pan ?? null),
    phone: s(c?.phone ?? null),
    email: s(c?.email ?? null),
    addressLine1: s(c?.addressLine1 ?? null),
    addressLine2: s(c?.addressLine2 ?? null),
    city: s(c?.city ?? null),
    stateName: s(c?.stateName ?? null),
    stateCode: s(c?.stateCode ?? null),
    pincode: s(c?.pincode ?? null),
    notes: s(c?.notes ?? null),
    isActive: c?.isActive ?? true,
    creditAllowed: c?.creditAllowed ?? false,
    creditLimit: c?.creditLimit === null || c?.creditLimit === undefined ? '' : String(c.creditLimit),
    creditDays: c?.creditDays === null || c?.creditDays === undefined ? '' : String(c.creditDays),
    interestRatePercent: c?.interestRatePercent === null || c?.interestRatePercent === undefined ? '' : String(c.interestRatePercent),
  }
}

const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

/**
 * Form values → API input. Without credit.manage the credit terms are taken
 * unchanged from the existing customer (or the safe defaults for a new one),
 * because the database rejects any change to them.
 */
export function formToCustomerInput(v: CustomerFormOutput, existing: Customer | null, canManageCredit: boolean): CustomerInput {
  const gstin = orNull(v.gstin)?.toUpperCase() ?? null
  const stateCode = orNull(v.stateCode) ?? (gstin ? stateCodeFromGstin(gstin) : null)
  const credit = canManageCredit
    ? {
        creditAllowed: v.creditAllowed,
        creditLimit: v.creditLimit.trim() === '' ? null : paiseToRupees(parseRupeesInput(v.creditLimit)!),
        creditDays: v.creditDays.trim() === '' ? null : Number(v.creditDays),
        interestRatePercent: v.interestRatePercent.trim() === '' ? null : Number(v.interestRatePercent),
      }
    : {
        creditAllowed: existing?.creditAllowed ?? false,
        creditLimit: existing?.creditLimit ?? null,
        creditDays: existing?.creditDays ?? null,
        interestRatePercent: existing?.interestRatePercent ?? null,
      }
  return {
    id: existing?.id,
    customerType: v.customerType,
    name: v.name.trim(),
    businessName: orNull(v.businessName),
    gstin,
    pan: orNull(v.pan)?.toUpperCase() ?? null,
    phone: orNull(v.phone),
    email: orNull(v.email),
    addressLine1: orNull(v.addressLine1),
    addressLine2: orNull(v.addressLine2),
    city: orNull(v.city),
    // GST place of supply: fall back to the state encoded in the GSTIN. The name follows the code.
    stateCode,
    stateName: stateCode ? (gstStateName(stateCode) ?? orNull(v.stateName)) : orNull(v.stateName),
    pincode: orNull(v.pincode),
    notes: orNull(v.notes),
    isActive: v.isActive,
    ...credit,
  }
}
