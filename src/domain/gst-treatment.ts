import { isValidGstin, stateCodeFromGstin, type SupplyType } from './gst'

/**
 * Determines how GST applies to a bill BEFORE it is finalised.
 * Mirrors the rules enforced by create_sales_invoice (migration 0015), so the POS can
 * show what is missing instead of failing at the server. The server remains the authority.
 *
 * It never invents a rate, HSN code or GSTIN: anything unknown becomes a blocker.
 */
export type SaleChannel = 'retail' | 'wholesale'
export type InvoiceKind = 'b2b' | 'b2c'

export interface TaxTreatmentInput {
  channel: SaleChannel
  seller: { gstin: string | null; stateCode: string | null }
  /** Business settings: is the price list for this channel GST-inclusive? */
  pricesIncludeTax: boolean
  customer: { selected: boolean; gstin: string | null; stateCode: string | null } | null
  /** Explicit place of supply chosen on the bill (two-digit state code), if any. */
  placeOfSupplyStateCode?: string | null
  lines: { label: string; gstRatePercent: number | null; hsnCode: string | null }[]
}

export type TaxReviewReason = 'seller_gstin_missing' | 'retail_place_of_supply_differs'

export interface TaxTreatment {
  /** Bill-level problems; empty when the bill can be finalised. */
  blockers: string[]
  /** Per-line problems, aligned with input.lines. */
  lineBlockers: string[][]
  reviewReasons: TaxReviewReason[]
  invoiceKind: InvoiceKind
  supplyType: SupplyType | null
  placeOfSupplyStateCode: string | null
  pricesIncludeTax: boolean
  /** "Tax Invoice" only when the business GSTIN is present; otherwise a plain "Invoice". */
  documentTitle: 'Tax Invoice' | 'Invoice'
}

const STATE_RE = /^\d{2}$/

export function determineTaxTreatment(input: TaxTreatmentInput): TaxTreatment {
  const blockers: string[] = []
  const reviewReasons: TaxReviewReason[] = []
  const sellerState = input.seller.stateCode && STATE_RE.test(input.seller.stateCode) ? input.seller.stateCode : null
  if (!sellerState) blockers.push('Set the business state code in Settings (needed for GST).')

  const customer = input.customer?.selected ? input.customer : null
  if (input.channel === 'wholesale' && !customer) {
    blockers.push('Select the wholesale customer (name, state and billing address are needed).')
  }

  const buyerGstin = customer?.gstin?.trim().toUpperCase() || null
  const b2b = buyerGstin !== null
  if (b2b) {
    if (!isValidGstin(buyerGstin)) blockers.push(`Customer GSTIN ${buyerGstin} fails the format/checksum check.`)
    if (!input.seller.gstin) blockers.push('Business GSTIN is not set in Settings: a B2B tax invoice cannot be issued.')
  } else if (!input.seller.gstin) {
    reviewReasons.push('seller_gstin_missing')
  }

  let pos = input.placeOfSupplyStateCode?.trim() || null
  if (pos && !STATE_RE.test(pos)) {
    blockers.push('Place of supply must be a two-digit state code.')
    pos = null
  } else if (!pos) {
    if (input.channel === 'retail' && !b2b) pos = sellerState
    else {
      pos = customer?.stateCode || (buyerGstin ? stateCodeFromGstin(buyerGstin) : null)
      if (!pos) blockers.push("Place of supply is missing: set the customer's state or choose the place of supply.")
    }
  }
  if (input.channel === 'retail' && pos && sellerState && pos !== sellerState) reviewReasons.push('retail_place_of_supply_differs')

  const lineBlockers = input.lines.map((line) => {
    const out: string[] = []
    if (line.gstRatePercent === null) out.push('No GST rate is configured for this product (Products → Edit).')
    if (b2b && !line.hsnCode) out.push('HSN code is required on a B2B tax invoice (Products → Edit).')
    return out
  })

  return {
    blockers,
    lineBlockers,
    reviewReasons,
    invoiceKind: b2b ? 'b2b' : 'b2c',
    supplyType: pos && sellerState ? (pos === sellerState ? 'intra_state' : 'inter_state') : null,
    placeOfSupplyStateCode: pos,
    pricesIncludeTax: input.pricesIncludeTax,
    documentTitle: input.seller.gstin ? 'Tax Invoice' : 'Invoice',
  }
}

export const TAX_REVIEW_LABELS: Record<TaxReviewReason, string> = {
  seller_gstin_missing: 'Business GSTIN not set — not a compliant tax invoice',
  retail_place_of_supply_differs: 'Retail sale with a place of supply outside the shop state — review',
}
