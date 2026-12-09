import type { BusinessSettings, InvoiceDetail, Payment } from '@/data/models'
import { amountInWords } from '@/domain/amount-in-words'
import { TAX_REVIEW_LABELS, type TaxReviewReason } from '@/domain/gst-treatment'
import { stateLabel } from '@/domain/indian-states'
import { rupeesToPaise } from '@/domain/money'
import { formatCurrency, formatDate, formatPercent, formatQuantity } from '@/lib/format'
import { cn } from '@/lib/utils'

function qty(l: InvoiceDetail['lines'][number]): string {
  return l.uom === 'meter' ? `${formatQuantity(l.quantity, Math.round(l.quantity * 1000) % 10 ? 3 : 2)} m` : `${l.quantity} pcs`
}

function seller(s: BusinessSettings | null) {
  if (!s) return { name: '—', lines: [] as string[] }
  return {
    name: s.tradeName || s.legalName || 'Business name not set (Settings)',
    lines: [
      s.legalName && s.tradeName && s.legalName !== s.tradeName ? s.legalName : null,
      [s.addressLine1, s.addressLine2].filter(Boolean).join(', ') || null,
      [s.city, s.stateName, s.pincode].filter(Boolean).join(', ') || null,
      s.phone ? `Phone: ${s.phone}` : null,
      s.email,
    ].filter((x): x is string => Boolean(x)),
  }
}

/**
 * Invoice layout. Used for the pre-save preview (mode="preview") and for saved invoices.
 * Print with the browser (app chrome is hidden via print:).
 *
 * - Retail: shows the GST-inclusive price the customer pays and the GST contained in it.
 * - Wholesale: shows the pre-tax rate, taxable value, CGST/SGST or IGST and the invoice total.
 * - Titled "Tax Invoice" only when the business GSTIN was on record when the invoice was issued.
 */
export function InvoiceDocument({
  invoice,
  settings,
  mode,
  payments = [],
  devPreview = false,
}: {
  invoice: InvoiceDetail
  settings: BusinessSettings | null
  mode: 'preview' | 'saved'
  payments?: Payment[]
  devPreview?: boolean
}) {
  const s = seller(settings)
  const intra = invoice.supplyType === 'intra_state'
  const retail = invoice.channel === 'retail'
  const inclusive = invoice.pricesIncludeTax
  const sellerGstin = mode === 'preview' ? (invoice.sellerGstin ?? settings?.gstin ?? null) : invoice.sellerGstin
  const isTaxInvoice = Boolean(sellerGstin)
  const reviewReasons = invoice.taxReviewReasons.filter((r): r is TaxReviewReason => r in TAX_REVIEW_LABELS)
  const taxTotal = invoice.cgst + invoice.sgst + invoice.igst
  const summary = new Map<string, { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number }>()
  for (const l of invoice.lines) {
    const k = `${l.hsnCode ?? '—'}|${l.gstRatePercent}`
    const row = summary.get(k) ?? { hsn: l.hsnCode ?? '—', rate: l.gstRatePercent, taxable: 0, cgst: 0, sgst: 0, igst: 0 }
    row.taxable += l.taxableValue
    row.cgst += l.cgst
    row.sgst += l.sgst
    row.igst += l.igst
    summary.set(k, row)
  }
  const confirmedPaid = payments.filter((p) => p.status === 'confirmed').reduce((a, p) => a + p.amount, 0)
  const pending = payments.filter((p) => p.status === 'pending_verification')

  return (
    <article
      className="relative mx-auto max-w-4xl rounded-lg border bg-white p-6 text-sm text-black shadow-sm print:max-w-none print:border-0 print:p-0 print:text-[11px] print:shadow-none"
      data-testid={`invoice-${invoice.channel}`}
    >
      {(invoice.status === 'cancelled' || mode === 'preview' || devPreview) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden" aria-hidden>
          <span className="-rotate-12 select-none text-6xl font-bold uppercase text-red-500/15">
            {invoice.status === 'cancelled' ? 'Cancelled' : mode === 'preview' ? 'Preview' : 'Dev preview'}
          </span>
        </div>
      )}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-4">
        <div>
          <h2 className="text-lg font-bold">{s.name}</h2>
          {s.lines.map((l) => (
            <p key={l} className="text-xs text-neutral-600">{l}</p>
          ))}
          {sellerGstin ? <p className="text-xs font-medium">GSTIN: {sellerGstin}</p> : <p className="text-xs font-medium text-red-600">GSTIN: not entered</p>}
          <p className="text-xs">State: {stateLabel(invoice.sellerStateCode)}</p>
        </div>
        <div className="text-right">
          <h1 className="text-xl font-bold uppercase tracking-wide">{isTaxInvoice ? 'Tax Invoice' : 'Invoice'}</h1>
          <p className={cn('text-xs font-semibold uppercase', retail ? 'text-emerald-700' : 'text-indigo-700')}>
            {retail ? 'Retail' : 'Wholesale'} · {invoice.invoiceKind === 'b2b' ? 'B2B' : 'B2C'}
          </p>
          <p>
            No. <strong>{invoice.invoiceNumber}</strong>
          </p>
          <p>Date: {formatDate(invoice.invoiceDate)}</p>
          {devPreview && <p className="text-xs font-semibold text-red-600">Development preview — not a valid tax invoice</p>}
        </div>
      </header>

      <section className="grid gap-4 border-b py-4 sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase text-neutral-500">Bill to</p>
          <p className="font-medium">{invoice.customerName}</p>
          {invoice.billingAddress && <p className="text-xs">{invoice.billingAddress}</p>}
          {invoice.customerPhone && <p className="text-xs">Phone: {invoice.customerPhone}</p>}
          {invoice.customerStateCode && !retail && <p className="text-xs">State: {stateLabel(invoice.customerStateCode)}</p>}
          {invoice.customerGstin ? (
            <p className="text-xs font-medium">GSTIN: {invoice.customerGstin}</p>
          ) : (
            !retail && <p className="text-xs text-neutral-500">Unregistered buyer (no GSTIN)</p>
          )}
        </div>
        <div className="sm:text-right">
          <p className="text-xs uppercase text-neutral-500">Place of supply</p>
          <p>
            {stateLabel(invoice.placeOfSupplyStateCode)} ({intra ? 'intra-state: CGST + SGST' : 'inter-state: IGST'})
          </p>
          {invoice.isCreditSale && (
            <p className="mt-1">
              Credit: {invoice.creditDays} days · Due <strong>{formatDate(invoice.dueDate)}</strong>
              <br />
              <span className="text-xs">Overdue interest {formatPercent(invoice.interestRatePercent)} p.a. (simple)</span>
            </p>
          )}
          <p className="text-xs text-neutral-600">{inclusive ? 'Prices are inclusive of GST' : 'Prices are exclusive of GST; GST is charged below'}</p>
        </div>
      </section>

      {retail ? (
        <div className="overflow-x-auto py-4 print:overflow-visible">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b bg-neutral-50 text-left">
                <th className="p-1.5">#</th>
                <th className="p-1.5">Item</th>
                <th className="p-1.5">HSN</th>
                <th className="p-1.5 text-right">Qty</th>
                <th className="p-1.5 text-right">Price{inclusive ? ' (incl. GST)' : ''}</th>
                <th className="p-1.5 text-right">Discount</th>
                <th className="p-1.5 text-right">GST %</th>
                <th className="p-1.5 text-right">Taxable value</th>
                <th className="p-1.5 text-right">GST</th>
                <th className="p-1.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((l) => (
                <tr key={l.lineNo} className="border-b align-top">
                  <td className="p-1.5">{l.lineNo}</td>
                  <td className="p-1.5">
                    {l.description}
                    {l.priceSource === 'negotiated' && <span className="block text-[10px] text-neutral-500">Special price (list {formatCurrency(l.listPrice)})</span>}
                  </td>
                  <td className="p-1.5">{l.hsnCode ?? '—'}</td>
                  <td className="p-1.5 text-right tabular-nums">{qty(l)}</td>
                  <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.unitPrice)}</td>
                  <td className="p-1.5 text-right tabular-nums">{l.lineDiscount + l.billDiscountShare ? formatCurrency(l.lineDiscount + l.billDiscountShare) : '—'}</td>
                  <td className="p-1.5 text-right tabular-nums">{formatPercent(l.gstRatePercent)}</td>
                  <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.taxableValue)}</td>
                  <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.cgst + l.sgst + l.igst)}</td>
                  <td className="p-1.5 text-right font-medium tabular-nums">{formatCurrency(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto py-4 print:overflow-visible">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b bg-neutral-50 text-left">
                <th className="p-1.5">#</th>
                <th className="p-1.5">Description</th>
                <th className="p-1.5">HSN</th>
                <th className="p-1.5 text-right">Qty</th>
                <th className="p-1.5 text-right">Rate{inclusive ? ' (incl. GST)' : ' (excl. GST)'}</th>
                <th className="p-1.5 text-right">Discount</th>
                <th className="p-1.5 text-right">Taxable</th>
                <th className="p-1.5 text-right">GST %</th>
                {intra ? (
                  <>
                    <th className="p-1.5 text-right">CGST</th>
                    <th className="p-1.5 text-right">SGST</th>
                  </>
                ) : (
                  <th className="p-1.5 text-right">IGST</th>
                )}
                <th className="p-1.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((l) => (
                <tr key={l.lineNo} className="border-b align-top">
                  <td className="p-1.5">{l.lineNo}</td>
                  <td className="p-1.5">
                    {l.description}
                    {l.priceSource === 'negotiated' && <span className="block text-[10px] text-neutral-500">Negotiated (list {formatCurrency(l.listPrice)})</span>}
                  </td>
                  <td className="p-1.5">{l.hsnCode ?? '—'}</td>
                  <td className="p-1.5 text-right tabular-nums">{qty(l)}</td>
                  <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.unitPrice)}</td>
                  <td className="p-1.5 text-right tabular-nums">{l.lineDiscount + l.billDiscountShare ? formatCurrency(l.lineDiscount + l.billDiscountShare) : '—'}</td>
                  <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.taxableValue)}</td>
                  <td className="p-1.5 text-right tabular-nums">{formatPercent(l.gstRatePercent)}</td>
                  {intra ? (
                    <>
                      <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.cgst)}</td>
                      <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.sgst)}</td>
                    </>
                  ) : (
                    <td className="p-1.5 text-right tabular-nums">{formatCurrency(l.igst)}</td>
                  )}
                  <td className="p-1.5 text-right font-medium tabular-nums">{formatCurrency(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="grid gap-6 break-inside-avoid sm:grid-cols-2 print:grid-cols-2">
        <div>
          <p className="mb-1 text-xs uppercase text-neutral-500">{retail && inclusive ? 'GST included in the prices' : 'Tax summary'}</p>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left">
                <th className="p-1">HSN</th>
                <th className="p-1 text-right">Rate</th>
                <th className="p-1 text-right">Taxable</th>
                {intra ? (
                  <>
                    <th className="p-1 text-right">CGST</th>
                    <th className="p-1 text-right">SGST</th>
                  </>
                ) : (
                  <th className="p-1 text-right">IGST</th>
                )}
              </tr>
            </thead>
            <tbody>
              {[...summary.values()].map((r) => (
                <tr key={`${r.hsn}${r.rate}`} className="border-b">
                  <td className="p-1">{r.hsn}</td>
                  <td className="p-1 text-right">{formatPercent(r.rate)}</td>
                  <td className="p-1 text-right tabular-nums">{formatCurrency(r.taxable)}</td>
                  {intra ? (
                    <>
                      <td className="p-1 text-right tabular-nums">{formatCurrency(r.cgst)}</td>
                      <td className="p-1 text-right tabular-nums">{formatCurrency(r.sgst)}</td>
                    </>
                  ) : (
                    <td className="p-1 text-right tabular-nums">{formatCurrency(r.igst)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {retail && inclusive ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 self-start">
            <dt>Total of items (incl. GST)</dt>
            <dd className="text-right tabular-nums">{formatCurrency(invoice.grossAmount)}</dd>
            {invoice.discountAmount > 0 && (
              <>
                <dt>Discount</dt>
                <dd className="text-right tabular-nums">− {formatCurrency(invoice.discountAmount)}</dd>
              </>
            )}
            <dt className="text-neutral-600">Taxable value</dt>
            <dd className="text-right text-neutral-600 tabular-nums">{formatCurrency(invoice.taxableAmount)}</dd>
            {intra ? (
              <>
                <dt className="text-neutral-600">CGST included</dt>
                <dd className="text-right text-neutral-600 tabular-nums">{formatCurrency(invoice.cgst)}</dd>
                <dt className="text-neutral-600">SGST included</dt>
                <dd className="text-right text-neutral-600 tabular-nums">{formatCurrency(invoice.sgst)}</dd>
              </>
            ) : (
              <>
                <dt className="text-neutral-600">IGST included</dt>
                <dd className="text-right text-neutral-600 tabular-nums">{formatCurrency(invoice.igst)}</dd>
              </>
            )}
            {invoice.roundOff !== 0 && (
              <>
                <dt>Round off</dt>
                <dd className="text-right tabular-nums">{formatCurrency(invoice.roundOff)}</dd>
              </>
            )}
            <dt className="border-t pt-1 text-base font-bold">Amount payable</dt>
            <dd className="border-t pt-1 text-right text-base font-bold tabular-nums">{formatCurrency(invoice.grandTotal)}</dd>
          </dl>
        ) : (
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 self-start">
            <dt>Gross amount</dt>
            <dd className="text-right tabular-nums">{formatCurrency(invoice.grossAmount)}</dd>
            <dt>Discounts</dt>
            <dd className="text-right tabular-nums">− {formatCurrency(invoice.discountAmount)}</dd>
            <dt className="font-medium">Taxable value</dt>
            <dd className="text-right font-medium tabular-nums">{formatCurrency(invoice.taxableAmount)}</dd>
            {intra ? (
              <>
                <dt>CGST</dt>
                <dd className="text-right tabular-nums">{formatCurrency(invoice.cgst)}</dd>
                <dt>SGST</dt>
                <dd className="text-right tabular-nums">{formatCurrency(invoice.sgst)}</dd>
              </>
            ) : (
              <>
                <dt>IGST</dt>
                <dd className="text-right tabular-nums">{formatCurrency(invoice.igst)}</dd>
              </>
            )}
            <dt>Total GST</dt>
            <dd className="text-right tabular-nums">{formatCurrency(taxTotal)}</dd>
            <dt>Round off</dt>
            <dd className="text-right tabular-nums">{formatCurrency(invoice.roundOff)}</dd>
            <dt className="border-t pt-1 text-base font-bold">Invoice total</dt>
            <dd className="border-t pt-1 text-right text-base font-bold tabular-nums">{formatCurrency(invoice.grandTotal)}</dd>
          </dl>
        )}
      </section>

      <p className="mt-4 text-xs">
        <span className="text-neutral-500">Amount in words: </span>
        <strong>{amountInWords(rupeesToPaise(invoice.grandTotal))}</strong>
      </p>

      {mode === 'saved' && (
        <section className="mt-4 border-t pt-3 text-xs">
          <p>
            Paid (verified): <strong>{formatCurrency(confirmedPaid)}</strong> · Balance: <strong>{formatCurrency(Math.max(0, invoice.grandTotal - confirmedPaid))}</strong>
          </p>
          {pending.length > 0 && (
            <p className={cn('text-amber-700')}>
              {pending.length} payment(s) totalling {formatCurrency(pending.reduce((a, p) => a + p.amount, 0))} awaiting verification — not counted as paid.
            </p>
          )}
        </section>
      )}

      {!isTaxInvoice && (
        <p className="mt-3 rounded border border-red-300 px-2 py-1 text-xs text-red-700">
          The business GSTIN was not on record when this was issued, so it is not labelled a tax invoice. Enter the GSTIN in Settings.
        </p>
      )}
      {reviewReasons.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-xs text-amber-700 print:hidden">
          {reviewReasons.map((r) => (
            <li key={r}>Needs owner/accountant review: {TAX_REVIEW_LABELS[r]}</li>
          ))}
        </ul>
      )}
      {settings?.invoiceTerms && <p className="mt-4 whitespace-pre-line border-t pt-3 text-xs text-neutral-600">{settings.invoiceTerms}</p>}
      {invoice.notes && <p className="mt-2 text-xs">Note: {invoice.notes}</p>}
      {invoice.status === 'cancelled' && <p className="mt-2 text-xs font-semibold text-red-600">Cancelled: {invoice.cancelReason}</p>}
      <p className="mt-6 text-right text-xs text-neutral-500">Authorised signatory</p>
    </article>
  )
}
