import type { BusinessSettings, Customer, InvoiceDetail, SaleChannel } from '@/data/models'
import { addDays, todayInIndia } from '@/domain/dates'
import { financialYearLabel } from '@/domain/financial-year'
import type { SupplyType } from '@/domain/gst'
import type { TaxTreatment } from '@/domain/gst-treatment'
import type { InvoiceResult } from '@/domain/invoice'
import { bpToPercent, paiseToRupees } from '@/domain/money'
import { fromMilli } from '@/domain/quantity'

/** Converts a client-side computed invoice into the InvoiceDetail shape for the preview document. */
export function previewToInvoiceDetail(params: {
  result: InvoiceResult
  settings: BusinessSettings
  channel: SaleChannel
  supplyType: SupplyType
  placeOfSupplyStateCode: string
  treatment: Pick<TaxTreatment, 'invoiceKind' | 'reviewReasons' | 'pricesIncludeTax'>
  customer: Customer | null
  walkInName: string
  isCreditSale: boolean
  notes: string
}): InvoiceDetail {
  const { result, settings, customer } = params
  const today = todayInIndia()
  const creditDays = params.isCreditSale ? (customer?.creditDays ?? settings.defaultCreditDays) : null
  const r = paiseToRupees
  return {
    id: 'preview',
    invoiceNumber: 'PREVIEW',
    invoiceDate: today,
    createdAt: new Date().toISOString(),
    financialYear: financialYearLabel(today, settings.financialYearStartMonth),
    channel: params.channel,
    status: 'issued',
    customerId: customer?.id ?? null,
    customerName: customer ? customer.businessName?.trim() || customer.name : params.walkInName.trim() || 'Walk-in customer',
    customerGstin: customer?.gstin ?? null,
    customerPhone: customer?.phone ?? null,
    billingAddress: customer ? [customer.addressLine1, customer.addressLine2, customer.city, customer.stateName, customer.pincode].filter(Boolean).join(', ') || null : null,
    sellerStateCode: settings.stateCode ?? '—',
    placeOfSupplyStateCode: params.placeOfSupplyStateCode,
    supplyType: params.supplyType,
    pricesIncludeTax: params.treatment.pricesIncludeTax,
    invoiceKind: params.treatment.invoiceKind,
    sellerGstin: settings.gstin,
    sellerLegalName: settings.legalName ?? settings.tradeName,
    customerStateCode: customer?.stateCode ?? null,
    taxReviewReasons: [...params.treatment.reviewReasons],
    grossAmount: r(result.totals.grossPaise),
    discountAmount: r(result.totals.discountPaise),
    taxableAmount: r(result.totals.taxablePaise),
    cgst: r(result.totals.cgstPaise),
    sgst: r(result.totals.sgstPaise),
    igst: r(result.totals.igstPaise),
    roundOff: r(result.totals.roundOffPaise),
    grandTotal: r(result.totals.grandTotalPaise),
    isCreditSale: params.isCreditSale,
    creditDays,
    dueDate: creditDays === null ? null : addDays(today, creditDays),
    interestRatePercent: params.isCreditSale ? (customer?.interestRatePercent ?? settings.overdueInterestRatePercent) : null,
    notes: params.notes.trim() || null,
    cancelReason: null,
    lines: result.lines.map((l, i) => ({
      lineNo: i + 1,
      description: l.description,
      hsnCode: l.hsnCode,
      uom: l.uom,
      quantity: fromMilli(l.quantityMilli),
      listPrice: r(l.listPricePaise),
      unitPrice: r(l.unitPricePaise),
      priceSource: l.priceSource,
      discountPercent: bpToPercent(l.discountPercentBp ?? 0),
      discountAmount: r(l.discountAmountPaise ?? 0),
      grossAmount: r(l.grossPaise),
      lineDiscount: r(l.lineDiscountPaise),
      billDiscountShare: r(l.billDiscountSharePaise),
      taxableValue: r(l.taxablePaise),
      gstRatePercent: bpToPercent(l.gstRateBp),
      cgst: r(l.cgstPaise),
      sgst: r(l.sgstPaise),
      igst: r(l.igstPaise),
      lineTotal: r(l.lineTotalPaise),
      rollId: null,
    })),
  }
}
