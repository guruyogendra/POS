import { z } from 'zod'

import type { BusinessSettingsInput } from '@/data/models'
import { formatInvoiceNumber, shortFinancialYearLabel, financialYearLabel } from '@/domain/financial-year'
import { isValidGstin } from '@/domain/gst'
import { todayInIndia } from '@/domain/dates'
import { stateName as gstStateName } from '@/domain/indian-states'

import { GSTIN_INVALID_MESSAGE, gstIdentityIssues, PAN_INVALID_MESSAGE, PAN_RE } from './gst-identity'

const text = (max = 200) => z.string().trim().max(max, { error: `At most ${max} characters` })
const optionalPattern = (re: RegExp, msg: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === '' || re.test(v), { error: msg })

/** Form values are strings for text/number inputs; converted to BusinessSettings on submit. */
export const settingsSchema = z
  .object({
    legalName: text(),
    tradeName: text(),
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
    addressLine1: text(),
    addressLine2: text(),
    city: text(80),
    stateName: text(80),
    stateCode: optionalPattern(/^[0-9]{2}$/, 'Two-digit GST state code'),
    pincode: optionalPattern(/^[1-9][0-9]{5}$/, 'Six-digit PIN code'),
    phone: optionalPattern(/^[0-9+() -]{6,20}$/, 'Digits, spaces, +, - and brackets'),
    email: optionalPattern(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter a valid email'),
    currencyCode: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => /^[A-Z]{3}$/.test(v), { error: 'Three-letter ISO currency code' }),
    financialYearStartMonth: z.coerce.number().int().min(1).max(12),
    defaultCreditDays: z.coerce.number({ error: 'Enter a number' }).int({ error: 'Whole days' }).min(0).max(3650),
    overdueInterestRatePercent: z.coerce
      .number({ error: 'Enter a number' })
      .min(0)
      .max(100)
      .refine((v) => Number.isInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-9, { error: 'At most 2 decimals' }),
    interestGraceDays: z.coerce.number({ error: 'Enter a number' }).int({ error: 'Whole days' }).min(0).max(365),
    blockCreditWhenOverdue: z.boolean(),
    retailPricesIncludeTax: z.boolean(),
    wholesalePricesIncludeTax: z.boolean(),
    roundOffInvoiceTotal: z.boolean(),
    invoicePrefix: z.string().trim().regex(/^[A-Za-z0-9]{1,8}$/, { error: '1–8 letters or digits' }),
    invoiceNumberPadding: z.coerce.number().int().min(1).max(10),
    invoiceIncludeFinancialYear: z.boolean(),
    invoiceSeparator: z.enum(['/', '-']),
    invoiceTerms: text(2000),
    remnantThresholdMeters: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d+(\.\d{1,3})?$/.test(v) && Number(v) > 0), { error: 'Blank, or meters > 0 (up to 3 decimals)' }),
    replenishmentDayOfMonth: z
      .string()
      .trim()
      .refine((v) => v === '' || (/^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= 28), { error: 'Blank, or a day from 1 to 28' }),
  })
  .superRefine((v, ctx) => {
    const length = v.invoicePrefix.length + 1 + v.invoiceNumberPadding + (v.invoiceIncludeFinancialYear ? 6 : 0)
    if (length > 16) {
      ctx.addIssue({
        code: 'custom',
        path: ['invoicePrefix'],
        message: `Invoice numbers would be ${length} characters; GST allows at most 16. Shorten the prefix or padding.`,
      })
    }
    for (const issue of gstIdentityIssues(v)) ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
  })

export type SettingsFormInput = z.input<typeof settingsSchema>
export type SettingsFormOutput = z.output<typeof settingsSchema>

export function toFormValues(s: BusinessSettingsInput): SettingsFormInput {
  return {
    legalName: s.legalName ?? '',
    tradeName: s.tradeName ?? '',
    gstin: s.gstin ?? '',
    pan: s.pan ?? '',
    addressLine1: s.addressLine1 ?? '',
    addressLine2: s.addressLine2 ?? '',
    city: s.city ?? '',
    stateName: s.stateName ?? '',
    stateCode: s.stateCode ?? '',
    pincode: s.pincode ?? '',
    phone: s.phone ?? '',
    email: s.email ?? '',
    currencyCode: s.currencyCode,
    financialYearStartMonth: s.financialYearStartMonth,
    defaultCreditDays: s.defaultCreditDays,
    overdueInterestRatePercent: s.overdueInterestRatePercent,
    interestGraceDays: s.interestGraceDays,
    blockCreditWhenOverdue: s.blockCreditWhenOverdue,
    retailPricesIncludeTax: s.retailPricesIncludeTax,
    wholesalePricesIncludeTax: s.wholesalePricesIncludeTax,
    roundOffInvoiceTotal: s.roundOffInvoiceTotal,
    invoicePrefix: s.invoicePrefix,
    invoiceNumberPadding: s.invoiceNumberPadding,
    invoiceIncludeFinancialYear: s.invoiceIncludeFinancialYear,
    invoiceSeparator: s.invoiceSeparator,
    invoiceTerms: s.invoiceTerms ?? '',
    remnantThresholdMeters: s.remnantThresholdMeters === null ? '' : String(s.remnantThresholdMeters),
    replenishmentDayOfMonth: s.replenishmentDayOfMonth === null ? '' : String(s.replenishmentDayOfMonth),
  }
}

const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

export function fromFormValues(v: SettingsFormOutput): BusinessSettingsInput {
  return {
    legalName: orNull(v.legalName),
    tradeName: orNull(v.tradeName),
    gstin: orNull(v.gstin),
    pan: orNull(v.pan),
    addressLine1: orNull(v.addressLine1),
    addressLine2: orNull(v.addressLine2),
    city: orNull(v.city),
    // The state is picked from the GST state list; the name always follows the code.
    stateName: v.stateCode ? (gstStateName(v.stateCode) ?? orNull(v.stateName)) : orNull(v.stateName),
    stateCode: orNull(v.stateCode),
    pincode: orNull(v.pincode),
    phone: orNull(v.phone),
    email: orNull(v.email),
    currencyCode: v.currencyCode,
    financialYearStartMonth: v.financialYearStartMonth,
    defaultCreditDays: v.defaultCreditDays,
    overdueInterestRatePercent: v.overdueInterestRatePercent,
    interestGraceDays: v.interestGraceDays,
    blockCreditWhenOverdue: v.blockCreditWhenOverdue,
    retailPricesIncludeTax: v.retailPricesIncludeTax,
    wholesalePricesIncludeTax: v.wholesalePricesIncludeTax,
    roundOffInvoiceTotal: v.roundOffInvoiceTotal,
    invoicePrefix: v.invoicePrefix,
    invoiceNumberPadding: v.invoiceNumberPadding,
    invoiceIncludeFinancialYear: v.invoiceIncludeFinancialYear,
    invoiceSeparator: v.invoiceSeparator,
    invoiceTerms: orNull(v.invoiceTerms),
    remnantThresholdMeters: v.remnantThresholdMeters === '' ? null : Number(v.remnantThresholdMeters),
    replenishmentDayOfMonth: v.replenishmentDayOfMonth === '' ? null : Number(v.replenishmentDayOfMonth),
  }
}

/** Example of the next invoice number for the current configuration (or an error message). */
export function previewInvoiceNumber(
  v: Pick<SettingsFormInput, 'invoicePrefix' | 'invoiceNumberPadding' | 'invoiceIncludeFinancialYear' | 'invoiceSeparator' | 'financialYearStartMonth'>,
  today = todayInIndia(),
): string {
  try {
    const fy = financialYearLabel(today, Number(v.financialYearStartMonth))
    return formatInvoiceNumber(
      {
        prefix: String(v.invoicePrefix ?? ''),
        padding: Number(v.invoiceNumberPadding),
        includeFinancialYear: Boolean(v.invoiceIncludeFinancialYear),
        separator: String(v.invoiceSeparator ?? '/'),
      },
      1,
      shortFinancialYearLabel(fy),
    )
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}
