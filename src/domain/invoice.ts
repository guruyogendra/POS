import { allocateProportionally, assertInteger } from './decimal'
import { DomainError, assert } from './errors'
import { computeGstExclusive, computeGstInclusive, type SupplyType } from './gst'
import { roundToRupee, type BasisPoints, type Paise } from './money'
import type { PriceSource } from './pricing'
import { priceLine } from './pricing'
import type { Milli, UomKind } from './quantity'

export interface InvoiceLineInput {
  key: string
  description: string
  hsnCode: string | null
  uom: UomKind
  quantityMilli: Milli
  unitPricePaise: Paise
  listPricePaise: Paise
  priceSource: PriceSource
  discountPercentBp?: BasisPoints
  discountAmountPaise?: Paise
  gstRateBp: BasisPoints
}

export interface InvoiceInput {
  lines: InvoiceLineInput[]
  supplyType: SupplyType
  /** If true, unit prices already include GST. */
  pricesIncludeTax: boolean
  /** Bill-level discount, spread across lines (pre-tax) in proportion to line value. */
  billDiscountPaise?: Paise
  /** Round grand total to the nearest rupee and show the difference as round-off. */
  roundOffToRupee: boolean
}

export interface InvoiceLineResult extends InvoiceLineInput {
  grossPaise: Paise
  lineDiscountPaise: Paise
  billDiscountSharePaise: Paise
  taxablePaise: Paise
  cgstPaise: Paise
  sgstPaise: Paise
  igstPaise: Paise
  lineTotalPaise: Paise
}

export interface TaxSummaryRow {
  hsnCode: string | null
  gstRateBp: BasisPoints
  taxablePaise: Paise
  cgstPaise: Paise
  sgstPaise: Paise
  igstPaise: Paise
}

export interface InvoiceTotals {
  grossPaise: Paise
  discountPaise: Paise
  taxablePaise: Paise
  cgstPaise: Paise
  sgstPaise: Paise
  igstPaise: Paise
  taxPaise: Paise
  totalBeforeRoundOffPaise: Paise
  roundOffPaise: Paise
  grandTotalPaise: Paise
}

export interface InvoiceResult {
  lines: InvoiceLineResult[]
  totals: InvoiceTotals
  taxSummary: TaxSummaryRow[]
}

/**
 * Computes a GST invoice exactly (integer paise).
 * Order: line gross → line discount → bill discount share → taxable value → GST → totals → round-off.
 * This mirrors the server-side calculation in the create_sales_invoice() database function.
 */
export function computeInvoice(input: InvoiceInput): InvoiceResult {
  assert(input.lines.length > 0, 'EMPTY_INVOICE', 'An invoice needs at least one line')
  const billDiscount = input.billDiscountPaise ?? 0
  assertInteger(billDiscount, 'billDiscount')
  assert(billDiscount >= 0, 'INVALID_DISCOUNT', 'Bill discount cannot be negative')

  const priced = input.lines.map((line) =>
    priceLine(line.quantityMilli, line.unitPricePaise, {
      percentBp: line.discountPercentBp,
      amountPaise: line.discountAmountPaise,
    }),
  )
  const netSum = priced.reduce((s, p) => s + p.netPaise, 0)
  if (billDiscount > netSum) {
    throw new DomainError('DISCOUNT_EXCEEDS_AMOUNT', 'Bill discount cannot exceed the invoice value')
  }
  const shares = allocateProportionally(billDiscount, priced.map((p) => p.netPaise))

  const lines: InvoiceLineResult[] = input.lines.map((line, i) => {
    const p = priced[i]!
    const afterDiscount = p.netPaise - shares[i]!
    const gst = input.pricesIncludeTax
      ? computeGstInclusive(afterDiscount, line.gstRateBp, input.supplyType)
      : computeGstExclusive(afterDiscount, line.gstRateBp, input.supplyType)
    return {
      ...line,
      grossPaise: p.grossPaise,
      lineDiscountPaise: p.discountPaise,
      billDiscountSharePaise: shares[i]!,
      taxablePaise: gst.taxablePaise,
      cgstPaise: gst.cgstPaise,
      sgstPaise: gst.sgstPaise,
      igstPaise: gst.igstPaise,
      lineTotalPaise: gst.taxablePaise + gst.taxPaise,
    }
  })

  const sum = (pick: (l: InvoiceLineResult) => number) => lines.reduce((s, l) => s + pick(l), 0)
  const grossPaise = sum((l) => l.grossPaise)
  const discountPaise = sum((l) => l.lineDiscountPaise + l.billDiscountSharePaise)
  const taxablePaise = sum((l) => l.taxablePaise)
  const cgstPaise = sum((l) => l.cgstPaise)
  const sgstPaise = sum((l) => l.sgstPaise)
  const igstPaise = sum((l) => l.igstPaise)
  const taxPaise = cgstPaise + sgstPaise + igstPaise
  const totalBeforeRoundOffPaise = taxablePaise + taxPaise
  const grandTotalPaise = input.roundOffToRupee ? roundToRupee(totalBeforeRoundOffPaise) : totalBeforeRoundOffPaise

  const summary = new Map<string, TaxSummaryRow>()
  for (const l of lines) {
    const key = `${l.hsnCode ?? ''}|${l.gstRateBp}`
    const row = summary.get(key) ?? {
      hsnCode: l.hsnCode,
      gstRateBp: l.gstRateBp,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
    }
    row.taxablePaise += l.taxablePaise
    row.cgstPaise += l.cgstPaise
    row.sgstPaise += l.sgstPaise
    row.igstPaise += l.igstPaise
    summary.set(key, row)
  }

  return {
    lines,
    totals: {
      grossPaise,
      discountPaise,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      taxPaise,
      totalBeforeRoundOffPaise,
      roundOffPaise: grandTotalPaise - totalBeforeRoundOffPaise,
      grandTotalPaise,
    },
    taxSummary: [...summary.values()],
  }
}
