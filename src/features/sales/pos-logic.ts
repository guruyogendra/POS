/**
 * Pure POS cart evaluation. Mirrors what the database will compute in
 * create_sales_invoice() so the cashier sees the same numbers before saving.
 * The server remains authoritative: it re-reads prices and re-computes all
 * amounts; this module only previews and validates.
 */
import type { BulkDiscountRuleModel, CatalogItem, LocationType, SaleDraft, SaleChannel } from '@/data/models'
import { DomainError } from '@/domain/errors'
import { determineSupplyType, type SupplyType } from '@/domain/gst'
import { computeInvoice, type InvoiceLineInput, type InvoiceResult } from '@/domain/invoice'
import { percentToBp, rupeesToPaise, paiseToRupees, type BasisPoints } from '@/domain/money'
import { bulkDiscountFor, effectiveDiscountBp, isWithinDiscountLimit, resolveUnitPrice, type BulkDiscountRule } from '@/domain/pricing'
import { fromMilli, MILLI, parseQuantity } from '@/domain/quantity'

export function priceFor(item: CatalogItem, channel: SaleChannel): number | null {
  return channel === 'retail' ? item.retailPrice : item.wholesalePrice
}

/**
 * Stock locations a sale may draw from. Retail sales use retail-shop stock and
 * wholesale sales use warehouse stock; only an owner override (permission
 * sales.alternative_source, also enforced in the database) allows the other channel.
 */
export function allowedLocationTypes(channel: SaleChannel, ownerOverride: boolean): LocationType[] {
  if (ownerOverride) return ['retail', 'warehouse']
  return channel === 'retail' ? ['retail'] : ['warehouse']
}

/** Stock figure to show for a channel (values are already limited to the user's permitted locations). */
export function channelStock(item: CatalogItem, channel: SaleChannel, ownerOverride: boolean): number {
  if (ownerOverride) return item.stockQuantity
  return channel === 'retail' ? item.retailQuantity : item.warehouseQuantity
}

export interface CartLine {
  key: string
  item: CatalogItem
  /** User input strings. */
  quantity: string
  negotiatedPrice: string
  discountPercent: string
  discountAmount: string
  /** True once the cashier edits the discount manually (stops automatic bulk discount). */
  discountTouched: boolean
  rollId: string | null
  rollCode: string | null
  warehouseId: string | null
  /** Available stock at the chosen source: roll remaining meters or warehouse pieces. */
  available: number | null
  /** The negotiated price was pre-filled from the customer's agreed price list. */
  customerPriceApplied?: boolean
}

export interface PosContext {
  channel: SaleChannel
  sellerStateCode: string | null
  placeOfSupplyStateCode: string | null
  pricesIncludeTax: boolean
  roundOffToRupee: boolean
  billDiscount: string
  bulkRules: BulkDiscountRuleModel[]
  /** Role discount limit in percent; null = none / user may approve. */
  roleDiscountLimitPercent: number | null
  canNegotiate: boolean
  canApproveBelowMinimum: boolean
}

export interface LineEvaluation {
  key: string
  quantityMilli: number | null
  listPrice: number | null
  unitPrice: number | null
  /** Bulk discount rule that applies at this quantity. */
  bulkRule: BulkDiscountRuleModel | null
  /** Discount % actually used: the bulk rule's % unless the cashier typed a discount. */
  effectiveDiscountPercent: string
  errors: string[]
  warnings: string[]
}

export interface CartEvaluation {
  lines: LineEvaluation[]
  supplyType: SupplyType | null
  invoice: InvoiceResult | null
  errors: string[]
  canSubmit: boolean
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

function parseMoney(value: string, label: string): number | null {
  const v = value.trim()
  if (v === '') return null
  if (!/^\d+(\.\d{1,2})?$/.test(v)) throw new DomainError('INVALID_AMOUNT', `${label} must be a positive amount with up to 2 decimals`)
  return rupeesToPaise(v)
}

function parsePercent(value: string): BasisPoints {
  const v = value.trim()
  if (v === '') return 0
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v) || Number(v) > 100) throw new DomainError('INVALID_DISCOUNT', 'Discount % must be 0–100')
  return percentToBp(v)
}

function toDomainRule(r: BulkDiscountRuleModel): BulkDiscountRule {
  return { id: r.id, minQuantityMilli: Math.round(r.minQuantity * MILLI), discountBp: percentToBp(r.discountPercent), tier: r.tier, isActive: r.isActive }
}

/** Bulk rule applicable to a line (respects optional category/product scoping). */
export function applicableBulkRule(rules: BulkDiscountRuleModel[], item: CatalogItem, channel: SaleChannel, quantityMilli: number): BulkDiscountRuleModel | null {
  const scoped = rules.filter((r) => (!r.categoryId || r.categoryId === item.categoryId) && (!r.productId || r.productId === item.productId))
  const best = bulkDiscountFor(scoped.map(toDomainRule), channel, quantityMilli)
  return best ? (scoped.find((r) => r.id === best.id) ?? null) : null
}

export function evaluateCart(lines: CartLine[], ctx: PosContext): CartEvaluation {
  const errors: string[] = []
  let supplyType: SupplyType | null = null
  if (!ctx.sellerStateCode) errors.push('Set the business GST state code in Settings before billing.')
  else {
    try {
      supplyType = determineSupplyType(ctx.sellerStateCode, ctx.placeOfSupplyStateCode || ctx.sellerStateCode)
    } catch (e) {
      errors.push(msg(e))
    }
  }

  const invoiceLines: InvoiceLineInput[] = []
  const evals: LineEvaluation[] = lines.map((line) => {
    const ev: LineEvaluation = { key: line.key, quantityMilli: null, listPrice: null, unitPrice: null, bulkRule: null, effectiveDiscountPercent: line.discountPercent, errors: [], warnings: [] }
    const { item } = line
    try {
      const qty = parseQuantity(line.quantity || '0', item.uom)
      ev.quantityMilli = qty
      if (item.uom === 'meter' && !line.rollId) ev.errors.push('Select the roll to cut from')
      if (item.uom === 'piece' && !line.warehouseId) ev.errors.push('Select the warehouse')
      if (line.available !== null && fromMilli(qty) > line.available) {
        ev.errors.push(`Only ${line.available} ${item.uom === 'meter' ? 'm' : 'pcs'} available at the selected source`)
      }
      if (item.gstRatePercent === null) ev.errors.push('No GST rate set for this product (Products → Edit)')

      const negotiated = parseMoney(line.negotiatedPrice, 'Negotiated price')
      if (negotiated !== null && !ctx.canNegotiate) ev.errors.push('You are not allowed to negotiate prices')
      const price = resolveUnitPrice(
        {
          retailPaise: item.retailPrice === null ? null : rupeesToPaise(item.retailPrice),
          wholesalePaise: item.wholesalePrice === null ? null : rupeesToPaise(item.wholesalePrice),
          minimumPaise:
            (ctx.channel === 'retail' ? item.retailMinPrice : item.wholesaleMinPrice) === null
              ? null
              : rupeesToPaise((ctx.channel === 'retail' ? item.retailMinPrice : item.wholesaleMinPrice)!),
        },
        ctx.channel,
        negotiated,
      )
      ev.listPrice = paiseToRupees(price.listPricePaise)
      ev.unitPrice = paiseToRupees(price.unitPricePaise)
      if (price.requiresApproval) {
        if (ctx.canApproveBelowMinimum) ev.warnings.push('Below the minimum price — you are approving it')
        else ev.errors.push('Below the minimum price — needs a manager/owner')
      }
      ev.bulkRule = negotiated === null ? applicableBulkRule(ctx.bulkRules, item, ctx.channel, qty) : null

      if (!line.discountTouched) ev.effectiveDiscountPercent = ev.bulkRule ? String(ev.bulkRule.discountPercent) : ''
      const discountPercentBp = parsePercent(ev.effectiveDiscountPercent)
      const discountAmountPaise = parseMoney(line.discountAmount, 'Discount amount') ?? 0
      if (ev.errors.length === 0) {
        invoiceLines.push({
          key: line.key,
          description: `${item.productName} (${item.sku})`,
          hsnCode: item.hsnCode,
          uom: item.uom,
          quantityMilli: qty,
          unitPricePaise: price.unitPricePaise,
          listPricePaise: price.listPricePaise,
          priceSource: price.source,
          discountPercentBp,
          discountAmountPaise,
          gstRateBp: percentToBp(item.gstRatePercent ?? 0),
        })
      }
    } catch (e) {
      ev.errors.push(msg(e))
    }
    return ev
  })

  let invoice: InvoiceResult | null = null
  if (lines.length === 0) errors.push('Add at least one item')
  const lineErrors = evals.some((e) => e.errors.length > 0)
  if (!lineErrors && supplyType && invoiceLines.length > 0) {
    try {
      invoice = computeInvoice({
        lines: invoiceLines,
        supplyType,
        pricesIncludeTax: ctx.pricesIncludeTax,
        billDiscountPaise: parseMoney(ctx.billDiscount, 'Bill discount') ?? 0,
        roundOffToRupee: ctx.roundOffToRupee,
      })
      if (ctx.roleDiscountLimitPercent !== null && !ctx.canApproveBelowMinimum) {
        const limitBp = percentToBp(ctx.roleDiscountLimitPercent)
        for (const l of invoice.lines) {
          const net = l.grossPaise - l.lineDiscountPaise - l.billDiscountSharePaise
          const eff = effectiveDiscountBp(l.quantityMilli, l.listPricePaise, net)
          if (!isWithinDiscountLimit(eff, limitBp)) {
            const ev = evals.find((x) => x.key === l.key)
            ev?.errors.push(`Discount ${(eff / 100).toFixed(2)}% exceeds your limit of ${ctx.roleDiscountLimitPercent}%`)
          }
        }
      }
    } catch (e) {
      errors.push(msg(e))
      invoice = null
    }
  }

  const anyErrors = errors.length > 0 || evals.some((e) => e.errors.length > 0)
  return { lines: evals, supplyType, invoice, errors, canSubmit: !anyErrors && invoice !== null }
}

export function toSaleDraft(
  lines: CartLine[],
  ctx: Pick<PosContext, 'channel' | 'placeOfSupplyStateCode' | 'billDiscount'>,
  customer: { customerId: string | null; customerName: string | null },
  isCreditSale: boolean,
  notes: string,
  evaluation?: CartEvaluation,
): SaleDraft {
  const pct = (l: CartLine) => evaluation?.lines.find((e) => e.key === l.key)?.effectiveDiscountPercent ?? l.discountPercent
  return {
    channel: ctx.channel,
    customerId: customer.customerId,
    customerName: customer.customerName,
    placeOfSupplyStateCode: ctx.placeOfSupplyStateCode,
    isCreditSale,
    billDiscount: ctx.billDiscount.trim() ? Number(ctx.billDiscount) : 0,
    notes: notes.trim() || null,
    lines: lines.map((l) => ({
      variantId: l.item.variantId,
      warehouseId: l.warehouseId!,
      rollId: l.item.uom === 'meter' ? l.rollId : null,
      quantity: Number(l.quantity),
      negotiatedPrice: l.negotiatedPrice.trim() ? Number(l.negotiatedPrice) : null,
      discountPercent: pct(l).trim() ? Number(pct(l)) : 0,
      discountAmount: l.discountAmount.trim() ? Number(l.discountAmount) : 0,
    })),
  }
}
