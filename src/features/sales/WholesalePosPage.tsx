import { useQuery } from '@tanstack/react-query'
import { Building2, Eye, ReceiptText, UserPlus } from 'lucide-react'
import { Link } from 'react-router'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { GST_STATES, stateLabel } from '@/domain/indian-states'
import { paiseToRupees } from '@/domain/money'
import { RequirePermission } from '@/features/auth/RequirePermission'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'

import { CHANNEL_THEME } from './channel-theme'
import { InvoicePreviewDialog } from './InvoicePreviewDialog'
import { CartLineEditor, CustomerPicker } from './PosComponents'
import { ChannelBanner, PaymentPanel, ProductBrowser, TaxNotices, WholesaleTotals } from './PosParts'
import { usePosSession } from './use-pos-session'

/**
 * WHOLESALE POS — registered businesses, traders and bulk buyers. Wholesale prices (GST added on
 * top by default), stock only from warehouse locations, customer + place of supply required,
 * B2B prerequisites (valid GSTIN, business GSTIN, HSN) checked here and again in the database.
 */
export function WholesalePosPage() {
  const api = useApi()
  const s = usePosSession('wholesale')
  const { can } = useAuth()
  const theme = CHANNEL_THEME.wholesale
  const locations = useQuery({ queryKey: ['locations', 'mine'], queryFn: () => api.locations.mine() })
  const sourceLocations = (locations.data ?? []).filter((l) => s.allowedTypes.includes(l.locationType))
  const t = s.evaluation.treatment
  const amountsFor = (key: string) => {
    const l = s.invoice?.lines.find((x) => x.key === key)
    return l ? { taxable: paiseToRupees(l.taxablePaise), tax: paiseToRupees(l.cgstPaise + l.sgstPaise + l.igstPaise), total: paiseToRupees(l.lineTotalPaise) } : null
  }
  const c = s.customer
  const billingAddress = c ? [c.addressLine1, c.addressLine2, c.city, c.stateName, c.pincode].filter(Boolean).join(', ') : ''
  const autoPos = c?.stateCode ?? (c?.gstin ? c.gstin.slice(0, 2) : null)

  return (
    <RequirePermission anyOf={['sales.wholesale']}>
      <ChannelBanner channel="wholesale" pricesIncludeTax={s.pricesIncludeTax} canSwitch={can('sales.create')} />
      <QueryState isLoading={s.settings.isLoading} error={s.settings.error}>
        {/* TOP: buyer, GST and source warehouse */}
        <Card className="mb-4">
          <CardContent className="grid gap-4 pt-4 md:grid-cols-[1.4fr_1fr_1fr]">
            <div className="grid content-start gap-2">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <Building2 className="size-4" aria-hidden /> Wholesale customer <span className="text-destructive">*</span>
                </p>
                {can('customers.manage') && (
                  <Button asChild size="sm" variant="ghost" className="h-7">
                    <Link to="/customers">
                      <UserPlus /> New customer
                    </Link>
                  </Button>
                )}
              </div>
              <CustomerPicker channel="wholesale" customer={s.customer} onSelect={s.selectCustomer} />
              {c && (s.customerPrices.data?.length ?? 0) > 0 && can('sales.negotiate_price') && (
                <Button size="sm" variant="outline" onClick={s.applyCustomerPrices}>
                  Apply agreed prices ({s.customerPrices.data?.length})
                </Button>
              )}
            </div>
            <div className="grid content-start gap-2 text-sm">
              <FormField label="Place of supply" htmlFor="placeOfSupply" hint={t.supplyType ? (t.supplyType === 'inter_state' ? 'Inter-state → IGST' : 'Same state → CGST + SGST') : undefined}>
                <NativeSelect id="placeOfSupply" value={s.placeOfSupply} onChange={(e) => s.setPlaceOfSupply(e.target.value)}>
                  <option value="">{autoPos ? `Customer state: ${stateLabel(autoPos)}` : 'Select the state…'}</option>
                  {GST_STATES.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.code} – {st.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <div>
                <p className="text-xs text-muted-foreground">Invoice type</p>
                <p className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className={t.invoiceKind === 'b2b' ? theme.chipActive : ''}>
                    {t.invoiceKind === 'b2b' ? 'B2B tax invoice' : 'B2C (unregistered buyer)'}
                  </Badge>
                  {c?.gstin && <span className="text-xs text-muted-foreground">GSTIN format checked — not verified on the GST portal</span>}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Billing address</p>
                <p className={cn('text-sm', !billingAddress && 'text-muted-foreground')}>{billingAddress || (c ? 'No address on file — add it in Customers' : '—')}</p>
              </div>
            </div>
            <div className="grid content-start gap-2">
              <FormField label="Dispatch from (warehouse)" htmlFor="sourceLocation" hint="Lines take stock from here when it has stock; you can change it per line.">
                <NativeSelect id="sourceLocation" value={s.preferredLocationId ?? ''} onChange={(e) => s.choosePreferredLocation(e.target.value || null)}>
                  <option value="">{locations.isLoading ? 'Loading…' : sourceLocations.length ? 'Automatic (most stock)' : 'No permitted warehouse'}</option>
                  {sourceLocations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.code}){l.locationType === 'retail' ? ' — retail shop' : ''}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              {can('sales.alternative_source') && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={s.ownerOverride} onChange={(e) => s.setOverride(e.target.checked)} />
                  Owner override: allow retail-shop stock for this wholesale sale
                </label>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          {/* LEFT: products */}
          <Card className="content-start">
            <CardContent className="pt-4">
              <ProductBrowser channel="wholesale" ownerOverride={s.ownerOverride} lowStockVariantIds={s.lowStockVariantIds} pricesIncludeTax={s.pricesIncludeTax} onAdd={s.addItem} />
            </CardContent>
          </Card>

          {/* RIGHT: cart, tax and payment */}
          <Card className="content-start">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ReceiptText className="size-4" aria-hidden /> Wholesale cart
                <span className="text-sm font-normal text-muted-foreground">({s.lines.length} {s.lines.length === 1 ? 'line' : 'lines'})</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {s.lines.length === 0 ? (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">Select the customer, then add products from the warehouse.</p>
              ) : (
                s.lines.map((line) => (
                  <CartLineEditor
                    key={line.key}
                    variant="wholesale"
                    line={line}
                    channel="wholesale"
                    allowedTypes={s.allowedTypes}
                    preferredLocationId={s.preferredLocationId}
                    canNegotiate={can('sales.negotiate_price')}
                    pricesIncludeTax={s.pricesIncludeTax}
                    evaluation={s.evaluation.lines.find((e) => e.key === line.key)}
                    amounts={amountsFor(line.key)}
                    onChange={(patch) => s.updateLine(line.key, patch)}
                    onRemove={() => s.removeLine(line.key)}
                  />
                ))
              )}

              <TaxNotices errors={s.lines.length || s.customer ? s.evaluation.errors.filter((e) => e !== 'Add at least one item') : []} reviewReasons={t.reviewReasons} />

              <FormField label={`Bill discount (₹, ${s.pricesIncludeTax ? 'off the GST-inclusive total' : 'reduces the taxable value'})`} htmlFor="billDiscount">
                <Input id="billDiscount" inputMode="decimal" value={s.billDiscount} onChange={(e) => s.setBillDiscount(e.target.value)} />
              </FormField>

              {s.invoice && <WholesaleTotals invoice={s.invoice} supplyType={s.evaluation.supplyType} paidNowPaise={s.paidNowPaise} upiPaise={s.upiPaise} balanceDuePaise={s.balanceDuePaise} />}

              <div className="grid gap-1">
                <p className="text-sm font-medium">Payment &amp; credit</p>
                <PaymentPanel session={s} />
              </div>

              <FormField label="Notes (printed — e.g. transport, PO number)" htmlFor="notes">
                <Textarea id="notes" rows={2} value={s.notes} onChange={(e) => s.setNotes(e.target.value)} />
              </FormField>

              <div className="grid grid-cols-[1fr_auto] gap-2">
                <Button className={cn('h-11 text-base', theme.button)} disabled={!s.canSave || !s.previewDetail} onClick={() => s.setPreviewOpen(true)} data-testid="preview-save">
                  <Eye /> Preview &amp; save · {formatCurrency(s.grandTotal)}
                </Button>
                <Button variant="ghost" className="h-11" onClick={s.reset} disabled={s.lines.length === 0 && !s.customer}>
                  Clear
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </QueryState>
      <InvoicePreviewDialog session={s} />
    </RequirePermission>
  )
}
