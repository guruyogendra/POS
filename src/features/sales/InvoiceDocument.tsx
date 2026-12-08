import type { BusinessSettings, InvoiceDetail, Payment } from '@/data/models'
import { amountInWords } from '@/domain/amount-in-words'
import { rupeesToPaise } from '@/domain/money'
import { formatCurrency, formatDate, formatPercent, formatQuantity } from '@/lib/format'
import { cn } from '@/lib/utils'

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
 * GST tax-invoice layout. Used for the pre-save preview (mode="preview") and
 * for saved invoices. Print with the browser (app chrome is hidden via print:).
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
    <article className="relative mx-auto max-w-4xl rounded-lg border bg-white p-6 text-sm text-black shadow-sm print:max-w-none print:border-0 print:p-0 print:shadow-none">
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
          {settings?.gstin && <p className="text-xs font-medium">GSTIN: {settings.gstin}</p>}
          <p className="text-xs">State code: {invoice.sellerStateCode}</p>
        </div>
        <div className="text-right">
          <h1 className="text-xl font-bold uppercase tracking-wide">Tax Invoice</h1>
          <p>
            No. <strong>{invoice.invoiceNumber}</strong>
          </p>
          <p>Date: {formatDate(invoice.invoiceDate)}</p>
          <p className="text-xs capitalize">{invoice.channel} sale</p>
          {devPreview && <p className="text-xs font-semibold text-red-600">Development preview — not a valid tax invoice</p>}
        </div>
      </header>

      <section className="grid gap-4 border-b py-4 sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase text-neutral-500">Bill to</p>
          <p className="font-medium">{invoice.customerName}</p>
          {invoice.billingAddress && <p className="text-xs">{invoice.billingAddress}</p>}
          {invoice.customerPhone && <p className="text-xs">Phone: {invoice.customerPhone}</p>}
          {invoice.customerGstin && <p className="text-xs font-medium">GSTIN: {invoice.customerGstin}</p>}
        </div>
        <div className="sm:text-right">
          <p className="text-xs uppercase text-neutral-500">Place of supply</p>
          <p>State code {invoice.placeOfSupplyStateCode} ({intra ? 'intra-state: CGST + SGST' : 'inter-state: IGST'})</p>
          {invoice.isCreditSale && (
            <p className="mt-1">
              Credit: {invoice.creditDays} days · Due <strong>{formatDate(invoice.dueDate)}</strong>
              <br />
              <span className="text-xs">Overdue interest {formatPercent(invoice.interestRatePercent)} p.a. (simple)</span>
            </p>
          )}
          {invoice.pricesIncludeTax && <p className="text-xs text-neutral-600">Prices are inclusive of GST</p>}
        </div>
      </section>

      <div className="overflow-x-auto py-4">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b bg-neutral-50 text-left">
              <th className="p-1.5">#</th>
              <th className="p-1.5">Description</th>
              <th className="p-1.5">HSN</th>
              <th className="p-1.5 text-right">Qty</th>
              <th className="p-1.5 text-right">Rate</th>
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
                <td className="p-1.5 text-right tabular-nums">{l.uom === 'meter' ? `${formatQuantity(l.quantity, Math.round(l.quantity * 1000) % 10 ? 3 : 2)} m` : `${l.quantity} pcs`}</td>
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

      <section className="grid gap-6 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-xs uppercase text-neutral-500">Tax summary</p>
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
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 self-start">
          <dt>Gross amount</dt>
          <dd className="text-right tabular-nums">{formatCurrency(invoice.grossAmount)}</dd>
          <dt>Discounts</dt>
          <dd className="text-right tabular-nums">− {formatCurrency(invoice.discountAmount)}</dd>
          <dt>Taxable value</dt>
          <dd className="text-right tabular-nums">{formatCurrency(invoice.taxableAmount)}</dd>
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
          <dt>Round off</dt>
          <dd className="text-right tabular-nums">{formatCurrency(invoice.roundOff)}</dd>
          <dt className="border-t pt-1 text-base font-bold">Grand total</dt>
          <dd className="border-t pt-1 text-right text-base font-bold tabular-nums">{formatCurrency(invoice.grandTotal)}</dd>
        </dl>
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

      {settings?.invoiceTerms && <p className="mt-4 whitespace-pre-line border-t pt-3 text-xs text-neutral-600">{settings.invoiceTerms}</p>}
      {invoice.notes && <p className="mt-2 text-xs">Note: {invoice.notes}</p>}
      {invoice.status === 'cancelled' && <p className="mt-2 text-xs font-semibold text-red-600">Cancelled: {invoice.cancelReason}</p>}
      <p className="mt-6 text-right text-xs text-neutral-500">Authorised signatory</p>
    </article>
  )
}
