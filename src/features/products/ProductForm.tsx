import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, Info, Plus, Trash2, Wand2 } from 'lucide-react'
import { useState } from 'react'
import { Controller, useFieldArray, useForm, useWatch, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { AttributeKind, AttributeScope, AttributeValue, FabricCount } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'

import {
  ATTRIBUTE_FIELDS,
  ATTRIBUTE_KINDS,
  categoryLabel,
  scopedAttributeValues,
  selectableOptions,
  splitBrandsByCategory,
  taxBasisSentence,
  taxBasisShort,
  taxRateLabel,
  unitLabel,
} from './catalog-utils'
import { attributeLabel, categoryProfile, type CategoryProfile } from './category-profiles'
import { OptionSelect } from './components'
import { GenerateVariantsDialog } from './GenerateVariantsDialog'
import { emptyVariant, formValuesToInput, productSchema, type ProductFormValues, type VariantFormValues } from './product-form-schema'
import {
  useAttributes,
  useAttributeScopes,
  useBrands,
  useBusinessSettings,
  useCategories,
  useFabricCounts,
  useHsnCodes,
  useInvalidateCatalog,
  useTaxRates,
  useUnits,
} from './queries'

interface VariantMasters {
  fabricCounts: FabricCount[]
  attributes: AttributeValue[]
  scopes: AttributeScope[]
  categoryId: string
  profile: CategoryProfile
  /** Show every attribute, not only the ones normally used in the category. */
  showAll: boolean
  retailBasis: string | null
  wholesaleBasis: string | null
}

/** A new, untouched variant row (replaced when variants are generated). */
const isPristineNew = (v: VariantFormValues) =>
  !v.variantId &&
  !v.sku.trim() &&
  !v.barcode.trim() &&
  !v.fabricCountId &&
  ATTRIBUTE_KINDS.every((k) => !v[ATTRIBUTE_FIELDS[k]]) &&
  !v.retailPrice &&
  !v.wholesalePrice

/**
 * Shared create/edit form. `productId` is set when editing. `costLoaded` is true when the product was
 * loaded with purchase costs (costs.view) — only then is the cost column shown.
 */
export function ProductForm({ productId, defaultValues, costLoaded }: { productId?: string; defaultValues: ProductFormValues; costLoaded: boolean }) {
  const api = useApi()
  const { can } = useAuth()
  const navigate = useNavigate()
  const invalidate = useInvalidateCatalog()
  const canPrice = can('pricing.manage')
  const showCost = costLoaded && can('costs.view')
  const sendCost = showCost && canPrice
  const [serverError, setServerError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)
  const [showAllAttributes, setShowAllAttributes] = useState(false)
  const settings = useBusinessSettings()

  const units = useUnits()
  const categories = useCategories()
  const fabricCounts = useFabricCounts()
  const attributes = useAttributes()
  const scopes = useAttributeScopes()
  const brands = useBrands()
  const hsnCodes = useHsnCodes()
  const taxRates = useTaxRates()

  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors, isDirty },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues,
  })
  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: 'variants',
  })
  const [categoryId, unitId, hsnCodeId, taxRateId, brandId, code] = useWatch({
    control,
    name: ['categoryId', 'unitId', 'hsnCodeId', 'taxRateId', 'brandId', 'code'],
  })

  const save = useMutation({
    mutationFn: (values: ProductFormValues) => api.catalog.saveProduct(formValuesToInput(values, productId, { sendCost })),
    onSuccess: async (id) => {
      setServerError(null)
      await invalidate()
      toast.success(productId ? 'Product updated' : 'Product created')
      void navigate(`/products/${id}`)
    },
    onError: (e) => {
      const message = errorMessage(e)
      setServerError(message)
      toast.error(message)
    },
  })

  const masters = [units, categories, fabricCounts, attributes, scopes, brands, hsnCodes, taxRates]
  const mastersLoading = masters.some((q) => q.isLoading)
  const mastersError = masters.find((q) => q.error)?.error

  const allCategories = categories.data ?? []
  const categoryOptions = selectableOptions(allCategories, categoryId).map((c) => ({
    value: c.id,
    label: categoryLabel(c, allCategories) + (c.isActive ? '' : ' (inactive)'),
  }))
  const categoryName = allCategories.find((c) => c.id === categoryId)?.name
  const { linked: linkedBrands, other: otherBrands } = splitBrandsByCategory(brands.data ?? [], categoryId)
  const brandOption = (b: { id: string; name: string; isActive: boolean }) => (
    <option key={b.id} value={b.id} disabled={!b.isActive && b.id !== brandId}>
      {b.name + (b.isActive ? '' : ' (inactive)')}
    </option>
  )
  const unitOptions = (units.data ?? []).map((u) => ({
    value: u.id,
    label: unitLabel(u),
  }))
  const allHsn = hsnCodes.data ?? []
  const hsnOptions = allHsn.map((h) => ({
    value: h.id,
    label: h.description ? `${h.code} — ${h.description}` : h.code,
  }))
  const allTaxRates = taxRates.data ?? []
  const taxOptions = selectableOptions(allTaxRates, taxRateId).map((t) => ({
    value: t.id,
    label: taxRateLabel(t) + (t.isActive ? '' : ' (inactive)'),
  }))

  const profile = categoryProfile(categoryId, allCategories)
  const variantMasters: VariantMasters = {
    fabricCounts: fabricCounts.data ?? [],
    attributes: attributes.data ?? [],
    scopes: scopes.data ?? [],
    categoryId,
    profile,
    showAll: showAllAttributes || profile.id === 'general',
    retailBasis: taxBasisShort('retail', settings.data),
    wholesaleBasis: taxBasisShort('wholesale', settings.data),
  }

  const onHsnChange = (id: string) => {
    setValue('hsnCodeId', id, { shouldDirty: true })
    const hsn = allHsn.find((h) => h.id === id)
    if (hsn?.defaultTaxRateId && !getValues('taxRateId')) {
      setValue('taxRateId', hsn.defaultTaxRateId, { shouldDirty: true })
      toast.info('GST rate filled from the HSN code default')
    }
  }

  const onGenerated = (rows: VariantFormValues[]) => {
    const kept = getValues('variants').filter((v) => !isPristineNew(v))
    replace([...kept, ...rows])
    toast.success(`${rows.length} variant(s) added — review and save`)
  }

  const unitKind = units.data?.find((u) => u.id === unitId)?.kind
  const variantsError = errors.variants?.root?.message ?? errors.variants?.message

  return (
    <QueryState isLoading={mastersLoading} error={mastersError}>
      <form onSubmit={(e) => void handleSubmit((v) => save.mutate(v))(e)} noValidate className="grid gap-4">
        {serverError && (
          <Alert variant="destructive" role="alert">
            <AlertTriangle aria-hidden />
            <AlertTitle>Could not save the product</AlertTitle>
            <AlertDescription>{serverError}</AlertDescription>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Product details</CardTitle>
            <CardDescription>Shared by all variants of this product.</CardDescription>
          </CardHeader>
          <CardContent className="grid items-start gap-4 md:grid-cols-2">
            <FormField label="Product code" htmlFor="code" error={errors.code?.message} hint="Letters, digits, . _ / - (max 30)">
              <Input id="code" placeholder="e.g. PRD-001" autoComplete="off" aria-invalid={Boolean(errors.code)} {...register('code')} />
            </FormField>
            <FormField label="Name" htmlFor="name" error={errors.name?.message}>
              <Input id="name" placeholder="e.g. Cotton shirting" aria-invalid={Boolean(errors.name)} {...register('name')} />
            </FormField>
            <FormField
              label="Category"
              htmlFor="categoryId"
              error={errors.categoryId?.message}
              hint="Sizes and other attribute values offered below depend on the category."
            >
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
                  <NativeSelect id="categoryId" value={field.value} onChange={(e) => field.onChange(e.target.value)} aria-invalid={Boolean(errors.categoryId)}>
                    <option value="">{categoryOptions.length ? 'Choose a category' : 'No categories — add one in Catalogue masters'}</option>
                    {categoryOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              />
            </FormField>
            <FormField
              label="Brand"
              htmlFor="brandId"
              hint="Optional. Brands linked to the category are listed first (links are edited in Catalogue masters → Brands)."
            >
              <Controller
                control={control}
                name="brandId"
                render={({ field }) => (
                  <NativeSelect id="brandId" value={field.value} onChange={(e) => field.onChange(e.target.value)}>
                    <option value="">— No brand —</option>
                    {linkedBrands.length > 0 && <optgroup label={`Brands for ${categoryName ?? 'this category'}`}>{linkedBrands.map(brandOption)}</optgroup>}
                    {otherBrands.length > 0 && <optgroup label={linkedBrands.length > 0 ? 'Other brands' : 'Brands'}>{otherBrands.map(brandOption)}</optgroup>}
                  </NativeSelect>
                )}
              />
            </FormField>
            <FormField
              label="Unit"
              htmlFor="unitId"
              error={errors.unitId?.message}
              hint={
                productId
                  ? 'The unit cannot be changed once stock has been recorded for this product.'
                  : unitKind === 'meter'
                    ? 'Sold by length; stock is tracked as rolls.'
                    : unitKind === 'piece'
                      ? 'Sold and stocked as whole pieces.'
                      : undefined
              }
            >
              <Controller
                control={control}
                name="unitId"
                render={({ field }) => (
                  <OptionSelect
                    id="unitId"
                    value={field.value}
                    onChange={field.onChange}
                    options={unitOptions}
                    placeholder="Choose a unit"
                    invalid={Boolean(errors.unitId)}
                  />
                )}
              />
            </FormField>
            <div className="flex h-full items-center gap-2 md:pt-5">
              <Controller
                control={control}
                name="isActive"
                render={({ field }) => <Switch id="isActive" checked={field.value} onCheckedChange={field.onChange} />}
              />
              <Label htmlFor="isActive">Active (available for sale)</Label>
            </div>
            <FormField label="Description" htmlFor="description" error={errors.description?.message} className="md:col-span-2">
              <Textarea id="description" rows={2} placeholder="Optional notes about this product" {...register('description')} />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>GST</CardTitle>
            <CardDescription>
              HSN code and GST rate printed on invoices. Products differ: set this product's own rate and HSN as confirmed by the owner/accountant — never
              guess.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid items-start gap-4 md:grid-cols-2">
            <FormField
              label="HSN code"
              htmlFor="hsnCodeId"
              hint={allHsn.length ? 'Optional. Choosing one fills an empty GST rate with its default.' : 'No HSN codes yet — add them in Catalogue masters.'}
            >
              <OptionSelect id="hsnCodeId" value={hsnCodeId} onChange={onHsnChange} options={hsnOptions} allowNone placeholder="—" />
            </FormField>
            <FormField label="GST rate" htmlFor="taxRateId">
              <Controller
                control={control}
                name="taxRateId"
                render={({ field }) => (
                  <OptionSelect
                    id="taxRateId"
                    value={field.value}
                    onChange={field.onChange}
                    options={taxOptions}
                    allowNone
                    placeholder="—"
                    disabled={allTaxRates.length === 0}
                  />
                )}
              />
            </FormField>
            {allTaxRates.length === 0 ? (
              <Alert className="md:col-span-2">
                <Info aria-hidden />
                <AlertTitle>No GST rates configured</AlertTitle>
                <AlertDescription>
                  An owner must add GST rates in Settings → GST before a rate can be assigned. Until then this product cannot be billed.
                </AlertDescription>
              </Alert>
            ) : (
              !taxRateId && (
                <Alert className="md:col-span-2">
                  <AlertTriangle aria-hidden />
                  <AlertTitle>GST rate not set</AlertTitle>
                  <AlertDescription>You can save without one, but billing this product is blocked until a GST rate is set.</AlertDescription>
                </Alert>
              )
            )}
            {!hsnCodeId && (
              <Alert className="border-amber-500/50 md:col-span-2">
                <AlertTriangle aria-hidden />
                <AlertTitle>HSN not set</AlertTitle>
                <AlertDescription>Optional for retail bills, but B2B invoices (customer with a GSTIN) need an HSN code on every line.</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Variants</CardTitle>
            <CardDescription>
              Each sellable combination of attributes has its own SKU and prices.
              {productId && ' Existing variants cannot be removed — switch them to inactive instead.'} {taxBasisSentence(settings.data)}
            </CardDescription>
            <CardAction className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setGenerating(true)}>
                <Wand2 aria-hidden /> Generate variants
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => append(emptyVariant())}>
                <Plus aria-hidden /> Add variant
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted/50 px-3 py-2 text-sm">
              <span className="flex items-start gap-2 text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                {categoryId ? profile.hint : 'Choose a category to see the attributes normally used for it.'}
              </span>
              {profile.id !== 'general' && (
                <span className="flex items-center gap-2">
                  <Switch id="show-all-attributes" checked={showAllAttributes} onCheckedChange={setShowAllAttributes} />
                  <Label htmlFor="show-all-attributes">Show all attributes</Label>
                </span>
              )}
            </div>
            {!canPrice && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                Prices{showCost ? ' and costs' : ''} are read-only: changing them needs the “pricing” permission (owner or manager).
              </p>
            )}
            {variantsError && (
              <p className="text-sm text-destructive" role="alert">
                {variantsError}
              </p>
            )}
            {fields.map((field, index) => (
              <VariantEditor
                key={field.id}
                index={index}
                control={control}
                register={register}
                errors={errors}
                masters={variantMasters}
                canPrice={canPrice}
                showCost={showCost}
                unitKind={unitKind}
                canRemove={!field.variantId && fields.length > 1}
                onRemove={() => remove(index)}
              />
            ))}
          </CardContent>
        </Card>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-end gap-2 border-t bg-background/95 px-1 py-3 backdrop-blur">
          {isDirty && <span className="mr-auto text-xs text-muted-foreground">Unsaved changes</span>}
          <Button type="button" variant="outline" asChild>
            <Link to={productId ? `/products/${productId}` : '/products'}>Cancel</Link>
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : productId ? 'Save changes' : 'Create product'}
          </Button>
        </div>
      </form>
      <GenerateVariantsDialog
        open={generating}
        onOpenChange={setGenerating}
        productCode={code}
        categoryId={categoryId}
        categoryName={categoryName}
        profile={profile}
        attributes={variantMasters.attributes}
        scopes={variantMasters.scopes}
        canPrice={canPrice}
        getExisting={() => getValues('variants')}
        onGenerate={onGenerated}
      />
    </QueryState>
  )
}

const ATTRIBUTE_ORDER: AttributeKind[] = ['size', 'colour', 'design', 'fabric', 'width', 'length', 'dimension', 'gsm', 'quality']

function VariantEditor({
  index,
  control,
  register,
  errors,
  masters,
  canPrice,
  showCost,
  unitKind,
  canRemove,
  onRemove,
}: {
  index: number
  control: Control<ProductFormValues>
  register: UseFormRegister<ProductFormValues>
  errors: FieldErrors<ProductFormValues>
  masters: VariantMasters
  canPrice: boolean
  showCost: boolean
  unitKind: 'meter' | 'piece' | undefined
  canRemove: boolean
  onRemove: () => void
}) {
  const e = errors.variants?.[index]
  const p = `variants.${index}` as const
  const id = (name: string) => `variant-${index}-${name}`
  const perUnit = unitKind === 'meter' ? ' / m' : unitKind === 'piece' ? ' / pc' : ''
  const variant = useWatch({ control, name: p })
  const isExisting = Boolean(variant.variantId)
  // Attributes normally used for the category, plus any that already have a value (never hide data).
  const visibleKinds = masters.showAll
    ? ATTRIBUTE_ORDER
    : ATTRIBUTE_ORDER.filter((k) => masters.profile.kinds.includes(k) || Boolean(variant[ATTRIBUTE_FIELDS[k]]))
  const showFabricCount = masters.showAll || masters.profile.fabricCount || Boolean(variant.fabricCountId)

  const attrSelect = (kind: AttributeKind) => {
    const name = ATTRIBUTE_FIELDS[kind]
    return (
      <FormField key={kind} label={attributeLabel(kind, masters.profile)} htmlFor={id(name)} error={e?.[name]?.message}>
        <Controller
          control={control}
          name={`${p}.${name}`}
          render={({ field }) => {
            const options = scopedAttributeValues(masters.attributes, masters.scopes, kind, masters.categoryId, field.value)
            const inScope = new Set(scopedAttributeValues(masters.attributes, masters.scopes, kind, masters.categoryId).map((a) => a.id))
            return (
              <NativeSelect id={id(name)} value={field.value} onChange={(ev) => field.onChange(ev.target.value)} aria-invalid={Boolean(e?.[name])}>
                <option value="">—</option>
                {options.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.value}
                    {!a.isActive ? ' (inactive)' : !inScope.has(a.id) ? ' (other category)' : ''}
                  </option>
                ))}
              </NativeSelect>
            )
          }}
        />
      </FormField>
    )
  }

  const moneyInput = (name: 'purchaseCost' | 'retailPrice' | 'retailMinPrice' | 'wholesalePrice' | 'wholesaleMinPrice', label: string) => {
    const basis = name.startsWith('retail') ? masters.retailBasis : name.startsWith('wholesale') ? masters.wholesaleBasis : null
    return (
      <FormField label={label + perUnit + (basis ? ` · ${basis}` : '')} htmlFor={id(name)} error={e?.[name]?.message}>
        <Controller
          control={control}
          name={`${p}.${name}`}
          render={({ field }) => (
            <Input
              id={id(name)}
              inputMode="decimal"
              placeholder="0.00"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              disabled={!canPrice}
              aria-invalid={Boolean(e?.[name])}
            />
          )}
        />
      </FormField>
    )
  }

  return (
    <fieldset className="grid gap-4 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">
        Variant {index + 1}
        {!isExisting && <span className="ml-1 text-xs font-normal text-muted-foreground">(new)</span>}
      </legend>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto] lg:items-end">
        <FormField label="SKU" htmlFor={id('sku')} error={e?.sku?.message}>
          <Input id={id('sku')} placeholder="e.g. SKU-001" autoComplete="off" aria-invalid={Boolean(e?.sku)} {...register(`${p}.sku`)} />
        </FormField>
        <FormField label="Barcode" htmlFor={id('barcode')} error={e?.barcode?.message}>
          <Input id={id('barcode')} placeholder="Optional" autoComplete="off" aria-invalid={Boolean(e?.barcode)} {...register(`${p}.barcode`)} />
        </FormField>
        <div className="flex h-8 items-center gap-2">
          <Controller
            control={control}
            name={`${p}.isActive`}
            render={({ field }) => <Switch id={id('active')} checked={field.value} onCheckedChange={field.onChange} />}
          />
          <Label htmlFor={id('active')}>Active</Label>
        </div>
        {canRemove ? (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove variant ${index + 1}`}>
            <Trash2 aria-hidden /> Remove
          </Button>
        ) : (
          <span className="hidden lg:block" />
        )}
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {visibleKinds.map(attrSelect)}
        {showFabricCount && (
          <FormField label="Fabric count" htmlFor={id('fabricCountId')} error={e?.fabricCountId?.message}>
            <Controller
              control={control}
              name={`${p}.fabricCountId`}
              render={({ field }) => (
                <NativeSelect id={id('fabricCountId')} value={field.value} onChange={(ev) => field.onChange(ev.target.value)}>
                  <option value="">—</option>
                  {masters.fabricCounts
                    .filter((f) => f.isActive || f.id === field.value)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label + (f.isActive ? '' : ' (inactive)')}
                      </option>
                    ))}
                </NativeSelect>
              )}
            />
          </FormField>
        )}
      </div>
      <div className={`grid items-start gap-4 sm:grid-cols-2 ${showCost ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        {showCost && moneyInput('purchaseCost', 'Purchase cost')}
        {moneyInput('retailPrice', 'Retail price')}
        {moneyInput('retailMinPrice', 'Retail minimum')}
        {moneyInput('wholesalePrice', 'Wholesale price')}
        {moneyInput('wholesaleMinPrice', 'Wholesale minimum')}
      </div>
    </fieldset>
  )
}
