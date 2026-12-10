import type { BusinessSettings, InvoiceDetail, Payment } from '@/data/models'
import { stateLabel } from '@/domain/indian-states'
import { paiseToRupees } from '@/domain/money'
import { formatCurrency, formatDate, formatDateTime, formatQuantity } from '@/lib/format'

import { summarizeReceipt } from './receipt-logic'

const METHOD: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', cheque: 'Cheque', card: 'Card' }

/**
 * Compact (80 mm) POS receipt. Payment status comes from the server's confirmed balance:
 * pending UPI payments are shown as PENDING and never as paid; a UPI reference (UTR) is
 * printed only once the payment has been verified.
 */
export function PosReceipt({
  invoice,
  settings,
  payments,
  outstanding,
  devPreview = false,
}: {
  invoice: InvoiceDetail
  settings: BusinessSettings | null
  payments: Payment[]
  /** Confirmed outstanding from invoice_balances. */
  outstanding: number
  devPreview?: boolean
}) {
  const r = summarizeReceipt({
    cancelled: invoice.status === 'cancelled',
    isCreditSale: invoice.isCreditSale,
    outstandingRupees: outstanding,
    grandTotalRupees: invoice.grandTotal,
    payments,
  })
  const rs = (p: number) => formatCurrency(paiseToRupees(p))
  const name = settings?.tradeName || settings?.legalName || 'Business name not set'
  const address = [settings?.addressLine1, settings?.addressLine2, settings?.city, settings?.pincode].filter(Boolean).join(', ')
  const intra = invoice.supplyType === 'intra_state'
  const live = payments.filter((p) => p.status !== 'rejected')

  return (
    <article className="pos-receipt mx-auto w-[80mm] max-w-full bg-white p-3 font-mono text-[11px] leading-snug text-black" data-testid="pos-receipt">
      <header className="text-center">
        <p className="text-sm font-bold">{name}</p>
        {address && <p>{address}</p>}
        {settings?.phone && <p>Ph: {settings.phone}</p>}
        {invoice.sellerGstin ? <p>GSTIN: {invoice.sellerGstin}</p> : <p>GSTIN not registered in Settings</p>}
        <p className="mt-1 font-bold">{invoice.sellerGstin ? 'TAX INVOICE' : 'INVOICE / RECEIPT'} · {invoice.channel === 'retail' ? 'RETAIL' : 'WHOLESALE'}</p>
        {devPreview && <p className="font-bold">DEVELOPMENT PREVIEW — NOT VALID</p>}
      </header>
      <hr className="my-1.5 border-dashed border-black" />
      <p>No: {invoice.invoiceNumber}</p>
      <p>Date: {formatDateTime(invoice.createdAt)}</p>
      <p>Customer: {invoice.customerName}</p>
      {invoice.customerGstin && <p>GSTIN: {invoice.customerGstin}</p>}
      <p>Place of supply: {stateLabel(invoice.placeOfSupplyStateCode)}</p>
      <hr className="my-1.5 border-dashed border-black" />
      {invoice.lines.map((l) => (
        <div key={l.lineNo} className="mb-1">
          <p className="font-semibold">{l.description}</p>
          <p className="flex justify-between">
            <span>
              {l.uom === 'meter' ? `${formatQuantity(l.quantity, 2)} m` : `${l.quantity} pcs`} × {formatCurrency(l.unitPrice)}
              {invoice.pricesIncludeTax ? ' (incl. GST)' : ''}
            </span>
            <span>{formatCurrency(l.lineTotal)}</span>
          </p>
          {l.lineDiscount + l.billDiscountShare > 0 && <p className="flex justify-between"><span>Discount</span><span>−{formatCurrency(l.lineDiscount + l.billDiscountShare)}</span></p>}
          <p className="flex justify-between text-[10px]">
            <span>HSN {l.hsnCode ?? '—'} · GST {l.gstRatePercent}% · taxable {formatCurrency(l.taxableValue)}</span>
          </p>
        </div>
      ))}
      <hr className="my-1.5 border-dashed border-black" />
      <dl className="grid grid-cols-[1fr_auto]">
        <dt>Taxable value</dt><dd className="text-right">{formatCurrency(invoice.taxableAmount)}</dd>
        {intra ? (
          <>
            <dt>CGST</dt><dd className="text-right">{formatCurrency(invoice.cgst)}</dd>
            <dt>SGST</dt><dd className="text-right">{formatCurrency(invoice.sgst)}</dd>
          </>
        ) : (
          <><dt>IGST</dt><dd className="text-right">{formatCurrency(invoice.igst)}</dd></>
        )}
        {invoice.roundOff !== 0 && <><dt>Round off</dt><dd className="text-right">{formatCurrency(invoice.roundOff)}</dd></>}
        <dt className="text-sm font-bold">TOTAL</dt><dd className="text-right text-sm font-bold">{formatCurrency(invoice.grandTotal)}</dd>
        {invoice.pricesIncludeTax && <dt className="col-span-2 text-[10px]">Prices include GST</dt>}
      </dl>
      <hr className="my-1.5 border-dashed border-black" />
      <p className="font-semibold">Payments</p>
      {live.length === 0 && <p>No payment recorded</p>}
      {live.map((p) => (
        <div key={p.id} className="mb-0.5">
          <p className="flex justify-between">
            <span>{METHOD[p.method] ?? p.method} {p.status === 'confirmed' ? '' : '(PENDING VERIFICATION)'}</span>
            <span>{formatCurrency(p.amount)}</span>
          </p>
          {p.method === 'cash' && p.cashTendered !== null && (
            <p className="flex justify-between text-[10px]"><span>Cash received {formatCurrency(p.cashTendered)}</span><span>Change {formatCurrency(p.changeReturned ?? 0)}</span></p>
          )}
          {p.method === 'upi' && p.status === 'confirmed' && p.reference && <p className="text-[10px]">UPI ref (UTR): {p.reference}</p>}
          {p.method === 'upi' && p.status !== 'confirmed' && <p className="text-[10px]">Not yet confirmed — not counted as paid</p>}
        </div>
      ))}
      <dl className="mt-1 grid grid-cols-[1fr_auto]">
        <dt>Paid (verified)</dt><dd className="text-right">{rs(r.paidPaise)}</dd>
        {r.pendingPaise > 0 && <><dt>Pending verification</dt><dd className="text-right">{rs(r.pendingPaise)}</dd></>}
        <dt className="font-bold">Balance due</dt><dd className="text-right font-bold">{rs(r.outstandingPaise)}</dd>
      </dl>
      {invoice.isCreditSale && invoice.dueDate && r.outstandingPaise > 0 && <p>Due date: {formatDate(invoice.dueDate)}</p>}
      <p className="mt-1.5 border border-black py-1 text-center text-sm font-bold" data-testid="receipt-status">{r.status}</p>
      {!invoice.sellerGstin && <p className="mt-1 text-center text-[10px]">Business GSTIN not entered: this is not a GST tax invoice.</p>}
      <p className="mt-2 text-center">Thank you</p>
    </article>
  )
}
