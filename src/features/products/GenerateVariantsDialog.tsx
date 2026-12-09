import { Info } from 'lucide-react'
import { useState } from 'react'

import { FormField } from '@/components/common/FormField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { AttributeKind, AttributeScope, AttributeValue } from '@/data/models'

import { ATTRIBUTE_LABELS, MONEY_RE, scopedAttributeValues } from './catalog-utils'
import { emptyVariant, type VariantFormValues } from './product-form-schema'
import { DEFAULT_SKU_PATTERN, generateVariants } from './variant-generator'

const KINDS = ['size', 'colour', 'design'] as const satisfies readonly AttributeKind[]
type GenKind = (typeof KINDS)[number]

export function GenerateVariantsDialog({
  open,
  onOpenChange,
  ...props
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  productCode: string
  categoryId: string
  categoryName: string | undefined
  attributes: AttributeValue[]
  scopes: AttributeScope[]
  canPrice: boolean
  getExisting: () => VariantFormValues[]
  onGenerate: (rows: VariantFormValues[]) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <GenerateVariantsBody {...props} onDone={() => onOpenChange(false)} />}
    </Dialog>
  )
}

function GenerateVariantsBody({
  productCode,
  categoryId,
  categoryName,
  attributes,
  scopes,
  canPrice,
  getExisting,
  onGenerate,
  onDone,
}: {
  productCode: string
  categoryId: string
  categoryName: string | undefined
  attributes: AttributeValue[]
  scopes: AttributeScope[]
  canPrice: boolean
  getExisting: () => VariantFormValues[]
  onGenerate: (rows: VariantFormValues[]) => void
  onDone: () => void
}) {
  const [selected, setSelected] = useState<Record<GenKind, string[]>>({ size: [], colour: [], design: [] })
  const [pattern, setPattern] = useState(DEFAULT_SKU_PATTERN)
  const [retail, setRetail] = useState('')
  const [wholesale, setWholesale] = useState('')
  // Read once when the dialog opens (the form does not change while it is open).
  const [existing] = useState(getExisting)

  const valuesOf = (kind: GenKind) => scopedAttributeValues(attributes, scopes, kind, categoryId)
  const pick = (kind: GenKind) => {
    const ids = new Set(selected[kind])
    return valuesOf(kind)
      .filter((a) => ids.has(a.id))
      .map((a) => ({ id: a.id, value: a.value }))
  }
  const toggle = (kind: GenKind, id: string, on: boolean) =>
    setSelected((s) => ({ ...s, [kind]: on ? [...s[kind], id] : s[kind].filter((x) => x !== id) }))

  const result = generateVariants({
    productCode: productCode.trim(),
    pattern,
    sizes: pick('size'),
    colours: pick('colour'),
    designs: pick('design'),
    existing: existing.map((v) => ({ sku: v.sku, sizeId: v.sizeId, colourId: v.colourId, designId: v.designId })),
  })
  const priceError = (v: string) => (v.trim() !== '' && !MONEY_RE.test(v.trim()) ? 'Enter an amount of 0 or more, up to 2 decimals' : undefined)
  const invalid = Boolean(priceError(retail) || priceError(wholesale))

  const submit = () => {
    const rows = result.variants.map((g) => ({
      ...emptyVariant(),
      sku: g.sku,
      sizeId: g.sizeId,
      colourId: g.colourId,
      designId: g.designId,
      retailPrice: canPrice ? retail.trim() : '',
      wholesalePrice: canPrice ? wholesale.trim() : '',
    }))
    onGenerate(rows)
    onDone()
  }

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Generate variants</DialogTitle>
        <DialogDescription>
          Pick sizes × colours (and optionally designs). One variant is added per combination; combinations already in the form are skipped.
        </DialogDescription>
      </DialogHeader>
      {!categoryId && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> Choose the product category first to see the sizes used in that category.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {KINDS.map((kind) => {
          const values = valuesOf(kind)
          return (
            <fieldset key={kind} className="grid content-start gap-1.5 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">{ATTRIBUTE_LABELS[kind]}</legend>
              {values.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No values{categoryName ? ` for ${categoryName}` : ''}. Add them in Catalogue masters → Attributes.
                </p>
              ) : (
                <div className="grid max-h-56 gap-1 overflow-y-auto">
                  {values.map((a) => {
                    const cid = `gen-${kind}-${a.id}`
                    return (
                      <label key={a.id} htmlFor={cid} className="flex cursor-pointer items-center gap-2 text-sm">
                        <input
                          id={cid}
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={selected[kind].includes(a.id)}
                          onChange={(e) => toggle(kind, a.id, e.target.checked)}
                        />
                        {a.value}
                      </label>
                    )
                  })}
                </div>
              )}
            </fieldset>
          )
        })}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="SKU pattern" htmlFor="gen-pattern" hint="Tokens: {CODE} {SIZE} {COLOUR} {DESIGN}. Unsafe characters are removed." className="sm:col-span-3">
          <Input id="gen-pattern" value={pattern} onChange={(e) => setPattern(e.target.value)} autoComplete="off" />
        </FormField>
        <FormField label="Default retail price" htmlFor="gen-retail" error={priceError(retail)} hint={canPrice ? 'Optional' : 'Needs the pricing permission'}>
          <Input id="gen-retail" inputMode="decimal" placeholder="0.00" value={retail} onChange={(e) => setRetail(e.target.value)} disabled={!canPrice} />
        </FormField>
        <FormField label="Default wholesale price" htmlFor="gen-wholesale" error={priceError(wholesale)} hint={canPrice ? 'Optional' : 'Needs the pricing permission'}>
          <Input id="gen-wholesale" inputMode="decimal" placeholder="0.00" value={wholesale} onChange={(e) => setWholesale(e.target.value)} disabled={!canPrice} />
        </FormField>
      </div>
      {!productCode.trim() && <p className="text-sm text-muted-foreground">Tip: enter the product code first so {'{CODE}'} is filled in.</p>}
      <div className="rounded-md bg-muted/50 p-3 text-sm" aria-live="polite">
        <p className="font-medium">
          {result.variants.length} new variant(s)
          {result.skippedExisting > 0 && <span className="font-normal text-muted-foreground"> · {result.skippedExisting} already exist (skipped)</span>}
        </p>
        {result.variants.length > 0 && (
          <p className="mt-1 font-mono text-xs break-all text-muted-foreground">
            {result.variants
              .slice(0, 12)
              .map((v) => v.sku)
              .join(', ')}
            {result.variants.length > 12 ? ', …' : ''}
          </p>
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="button" onClick={submit} disabled={result.variants.length === 0 || invalid}>
          Add {result.variants.length || ''} variant(s)
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
