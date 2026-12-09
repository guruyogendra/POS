import { CheckCircle2, Eye, ShoppingCart, UserRound } from 'lucide-react'
import { useState } from 'react'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { GST_STATES } from '@/domain/indian-states'
import { paiseToRupees } from '@/domain/money'
import { RequirePermission } from '@/features/auth/RequirePermission'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency } from '@/lib/format'
import { cn } from '@/lib/utils'

import { CHANNEL_THEME } from './channel-theme'
import { InvoicePreviewDialog } from './InvoicePreviewDialog'
import { CartLineEditor, CustomerPicker } from './PosComponents'
import { ChannelBanner, PaymentPanel, ProductBrowser, RetailTotals, TaxNotices } from './PosParts'
import { usePosSession } from './use-pos-session'

/**
 * RETAIL POS — walk-in customers. Retail prices (GST-inclusive by default: the customer pays
 * the shelf price), stock only from retail-shop locations (enforced again in the database).
 */
export function RetailPosPage() {
  const s = usePosSession('retail')
  const { can } = useAuth()
  const [showCustomer, setShowCustomer] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const theme = CHANNEL_THEME.retail
  const amountsFor = (key: string) => {
    const l = s.invoice?.lines.find((x) => x.key === key)
    return l ? { taxable: paiseToRupees(l.taxablePaise), tax: paiseToRupees(l.cgstPaise + l.sgstPaise + l.igstPaise), total: paiseToRupees(l.lineTotalPaise) } : null
  }

  return (
    <RequirePermission anyOf={['sales.create']}>
      <ChannelBanner channel="retail" pricesIncludeTax={s.pricesIncludeTax} canSwitch={can('sales.wholesale')} />
      <QueryState isLoading={s.settings.isLoading} error={s.settings.error}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
          <Card className="content-start">
            <CardContent className="pt-4">
              <ProductBrowser channel="retail" ownerOverride={s.ownerOverride} lowStockVariantIds={s.lowStockVariantIds} pricesIncludeTax={s.pricesIncludeTax} onAdd={s.addItem} />
              {can('sales.alternative_source') && (
                <label className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={s.ownerOverride} onChange={(e) => s.setOverride(e.target.checked)} />
                  Owner override: allow warehouse stock for this retail sale (recorded on the invoice lines)
                </label>
              )}
            </CardContent>
          </Card>

          <Card className="content-start lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShoppingCart className="size-4" aria-hidden /> Cart
                <span className="text-sm font-normal text-muted-foreground">({s.lines.length} {s.lines.length === 1 ? 'item' : 'items'})</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              {s.lines.length === 0 ? (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">Tap a product or scan a barcode to start the bill.</p>
              ) : (
                <div className="grid gap-2">
                  {s.lines.map((line) => (
                    <CartLineEditor
                      key={line.key}
                      variant="retail"
                      line={line}
                      channel="retail"
                      allowedTypes={s.allowedTypes}
                      canNegotiate={can('sales.negotiate_price')}
                      pricesIncludeTax={s.pricesIncludeTax}
                      evaluation={s.evaluation.lines.find((e) => e.key === line.key)}
                      amounts={amountsFor(line.key)}
                      onChange={(patch) => s.updateLine(line.key, patch)}
                      onRemove={() => s.removeLine(line.key)}
                    />
                  ))}
                </div>
              )}

              <div className="rounded-md border">
                <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm" onClick={() => setShowCustomer((v) => !v)} aria-expanded={showCustomer}>
                  <UserRound className="size-4" aria-hidden />
                  {s.customer ? (s.customer.businessName?.trim() || s.customer.name) : s.walkInName.trim() || 'Walk-in customer'}
                  <span className="ml-auto text-xs text-muted-foreground">{showCustomer ? 'Hide' : 'Add name / customer'}</span>
                </button>
                {showCustomer && (
                  <div className="grid gap-2 border-t p-3">
                    <CustomerPicker channel="retail" customer={s.customer} onSelect={s.selectCustomer} />
                    {!s.customer && (
                      <Input aria-label="Walk-in name" placeholder="Walk-in name (optional, printed on the bill)" value={s.walkInName} onChange={(e) => s.setWalkInName(e.target.value)} />
                    )}
                  </div>
                )}
              </div>

              <TaxNotices errors={s.lines.length ? s.evaluation.errors : []} reviewReasons={s.evaluation.treatment.reviewReasons} />

              {s.invoice && <RetailTotals invoice={s.invoice} supplyType={s.evaluation.supplyType} />}

              <PaymentPanel session={s} />

              <button type="button" className="text-left text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
                {showMore ? 'Hide bill discount, notes and delivery state' : 'Bill discount, notes, delivery to another state…'}
              </button>
              {showMore && (
                <div className="grid gap-2">
                  <FormField label="Bill discount (₹, off the GST-inclusive total)" htmlFor="billDiscount">
                    <Input id="billDiscount" inputMode="decimal" value={s.billDiscount} onChange={(e) => s.setBillDiscount(e.target.value)} />
                  </FormField>
                  <FormField label="Notes (printed)" htmlFor="notes">
                    <Textarea id="notes" rows={2} value={s.notes} onChange={(e) => s.setNotes(e.target.value)} />
                  </FormField>
                  <FormField
                    label="Place of supply"
                    htmlFor="placeOfSupply"
                    hint="Leave as the shop's state for counter sales. Choose another state only when goods are delivered there — such bills are flagged for review."
                  >
                    <NativeSelect id="placeOfSupply" value={s.placeOfSupply} onChange={(e) => s.setPlaceOfSupply(e.target.value)}>
                      <option value="">Shop state ({s.settings.data?.stateCode ?? 'not set'})</option>
                      {GST_STATES.map((st) => (
                        <option key={st.code} value={st.code}>
                          {st.code} – {st.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                </div>
              )}

              <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                <Button className={cn('h-11 text-base', theme.button)} disabled={!s.canSave || s.save.isPending} onClick={() => s.save.mutate()} data-testid="complete-sale">
                  <CheckCircle2 /> {s.save.isPending ? 'Saving…' : `Complete sale · ${formatCurrency(s.grandTotal)}`}
                </Button>
                <Button variant="outline" className="h-11" aria-label="Preview invoice" disabled={!s.previewDetail} onClick={() => s.setPreviewOpen(true)}>
                  <Eye />
                </Button>
                <Button variant="ghost" className="h-11" onClick={s.reset} disabled={s.lines.length === 0}>
                  Clear
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground">The server re-reads prices and GST rates, recalculates every amount and deducts stock in one transaction.</p>
            </CardContent>
          </Card>
        </div>
      </QueryState>
      <InvoicePreviewDialog session={s} />
    </RequirePermission>
  )
}
