import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, Info, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Controller, useFieldArray, useForm, useWatch, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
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
import type { AttributeKind, AttributeValue } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'

import { categoryLabel, selectableOptions, taxRateLabel, unitLabel } from './catalog-utils'
import { OptionSelect, type SelectOption } from './components'
import { emptyVariant, formValuesToInput, productSchema, type ProductFormValues } from './product-form-schema'
import { useAttributes, useCategories, useFabricCounts, useHsnCodes, useInvalidateCatalog, useTaxRates, useUnits } from './queries'

type MasterOption = SelectOption & { active: boolean }

interface VariantOptions {
  fabricCounts: MasterOption[]
  attributes: Record<AttributeKind, MasterOption[]>
}

/** Shared create/edit form. `productId` is set when editing. */
export function ProductForm({ productId, defaultValues }: { productId?: string; defaultValues: ProductFormValues }) {
  const api = useApi()
  const { can } = useAuth()
  const navigate = useNavigate()
  const invalidate = useInvalidateCatalog()
  const canPrice = can('pricing.manage')
  const [serverError, setServerError] = useState<string | null>(null)

  const units = useUnits()
  const categories = useCategories()
  const fabricCounts = useFabricCounts()
  const attributes = useAttributes()
  const hsnCodes = useHsnCodes()
  const taxRates = useTaxRates()

  const {
    register,
    control,
    handleSubmit,
    getValues,
    setValue,
    formState: { errors, isDirty },
  } = useForm<ProductFormValues>({ resolver: zodResolver(productSchema), defaultValues })
  const { fields, append, remove } = useFieldArray({ control, name: 'variants' })
  const [categoryId, unitId, hsnCodeId, taxRateId] = useWatch({ control, name: ['categoryId', 'unitId', 'hsnCodeId', 'taxRateId'] })

  const save = useMutation({
    mutationFn: (values: ProductFormValues) => api.catalog.saveProduct(formValuesToInput(values, productId)),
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

  const masters = [units, categories, fabricCounts, attributes, hsnCodes, taxRates]
  const mastersLoading = masters.some((q) => q.isLoading)
  const mastersError = masters.find((q) => q.error)?.error

  const allCategories = categories.data ?? []
  const categoryOptions = selectableOptions(allCategories, categoryId).map((c) => ({
    value: c.id,
    label: categoryLabel(c, allCategories) + (c.isActive ? '' : ' (inactive)'),
  }))
  const unitOptions = (units.data ?? []).map((u) => ({ value: u.id, label: unitLabel(u) }))
  const allHsn = hsnCodes.data ?? []
  const hsnOptions = allHsn.map((h) => ({ value: h.id, label: h.description ? `${h.code} — ${h.description}` : h.code }))
  const allTaxRates = taxRates.data ?? []
  const taxOptions = selectableOptions(allTaxRates, taxRateId).map((t) => ({
    value: t.id,
    label: taxRateLabel(t) + (t.isActive ? '' : ' (inactive)'),
  }))

  const attrOptions = (kind: AttributeKind): MasterOption[] =>
    (attributes.data ?? [])
      .filter((a: AttributeValue) => a.attribute === kind)
      .map((a) => ({ value: a.id, label: a.value + (a.isActive ? '' : ' (inactive)'), active: a.isActive }))
  const variantOptions: VariantOptions = {
    fabricCounts: (fabricCounts.data ?? []).map((f) => ({ value: f.id, label: f.label + (f.isActive ? '' : ' (inactive)'), active: f.isActive })),
    attributes: {
      colour: attrOptions('colour'), width: attrOptions('width'), design: attrOptions('design'), quality: attrOptions('quality'),
      size: attrOptions('size'), fabric: attrOptions('fabric'), dimension: attrOptions('dimension'), length: attrOptions('length'), gsm: attrOptions('gsm'),
    },
  }

  const onHsnChange = (id: string) => {
    setValue('hsnCodeId', id, { shouldDirty: true })
    const hsn = allHsn.find((h) => h.id === id)
    if (hsn?.defaultTaxRateId && !getValues('taxRateId')) {
      setValue('taxRateId', hsn.defaultTaxRateId, { shouldDirty: true })
      toast.info('GST rate filled from the HSN code default')
    }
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
            <FormField label="Category" htmlFor="categoryId" error={errors.categoryId?.message}>
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
                  <OptionSelect
                    id="categoryId"
                    value={field.value}
                    onChange={field.onChange}
                    options={categoryOptions}
                    placeholder={categoryOptions.length ? 'Choose a category' : 'No categories — add one in Catalogue masters'}
                    invalid={Boolean(errors.categoryId)}
                  />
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
                  <OptionSelect id="unitId" value={field.value} onChange={field.onChange} options={unitOptions} placeholder="Choose a unit" invalid={Boolean(errors.unitId)} />
                )}
              />
            </FormField>
            <FormField label="Description" htmlFor="description" error={errors.description?.message} className="md:col-span-2">
              <Textarea id="description" rows={2} placeholder="Optional notes about this product" {...register('description')} />
            </FormField>
            <div className="flex items-center gap-2">
              <Controller
                control={control}
                name="isActive"
                render={({ field }) => <Switch id="isActive" checked={field.value} onCheckedChange={field.onChange} />}
              />
              <Label htmlFor="isActive">Active (available for sale)</Label>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>GST</CardTitle>
            <CardDescription>HSN code and GST rate printed on invoices.</CardDescription>
          </CardHeader>
          <CardContent className="grid items-start gap-4 md:grid-cols-2">
            <FormField label="HSN code" htmlFor="hsnCodeId" hint={allHsn.length ? 'Optional. Choosing one fills an empty GST rate with its default.' : 'No HSN codes yet — add them in Catalogue masters.'}>
              <OptionSelect id="hsnCodeId" value={hsnCodeId} onChange={onHsnChange} options={hsnOptions} allowNone placeholder="—" />
            </FormField>
            <FormField label="GST rate" htmlFor="taxRateId">
              <Controller
                control={control}
                name="taxRateId"
                render={({ field }) => (
                  <OptionSelect id="taxRateId" value={field.value} onChange={field.onChange} options={taxOptions} allowNone placeholder="—" disabled={allTaxRates.length === 0} />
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
                  <AlertTitle>No GST rate set</AlertTitle>
                  <AlertDescription>You can save without one, but billing this product is blocked until a GST rate is set.</AlertDescription>
                </Alert>
              )
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Variants</CardTitle>
            <CardDescription>
              Each sellable combination of count, colour, width, design and quality has its own SKU and prices.
              {productId && ' Existing variants cannot be removed — switch them to inactive instead.'}
            </CardDescription>
            <CardAction>
              <Button type="button" variant="outline" size="sm" onClick={() => append(emptyVariant())}>
                <Plus aria-hidden /> Add variant
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-4">
            {!canPrice && (
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                Prices are read-only: changing retail/wholesale prices needs the “pricing” permission (owner or manager).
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
                options={variantOptions}
                canPrice={canPrice}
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
    </QueryState>
  )
}

function VariantEditor({
  index,
  control,
  register,
  errors,
  options,
  canPrice,
  unitKind,
  canRemove,
  onRemove,
}: {
  index: number
  control: Control<ProductFormValues>
  register: UseFormRegister<ProductFormValues>
  errors: FieldErrors<ProductFormValues>
  options: VariantOptions
  canPrice: boolean
  unitKind: 'meter' | 'piece' | undefined
  canRemove: boolean
  onRemove: () => void
}) {
  const e = errors.variants?.[index]
  const p = `variants.${index}` as const
  const id = (name: string) => `variant-${index}-${name}`
  const perUnit = unitKind === 'meter' ? ' / m' : unitKind === 'piece' ? ' / pc' : ''
  const isExisting = Boolean(useWatch({ control, name: `${p}.variantId` }))

  const attrSelect = (
    name: 'fabricCountId' | 'colourId' | 'widthId' | 'designId' | 'qualityId',
    label: string,
    opts: MasterOption[],
  ) => (
    <FormField label={label} htmlFor={id(name)} error={e?.[name]?.message}>
      <Controller
        control={control}
        name={`${p}.${name}`}
        render={({ field }) => (
          <OptionSelect
            id={id(name)}
            value={field.value}
            onChange={field.onChange}
            options={opts.filter((o) => o.active || o.value === field.value)}
            allowNone
            placeholder="—"
            invalid={Boolean(e?.[name])}
          />
        )}
      />
    </FormField>
  )

  const priceInput = (name: 'retailPrice' | 'retailMinPrice' | 'wholesalePrice' | 'wholesaleMinPrice', label: string) => (
    <FormField label={label + perUnit} htmlFor={id(name)} error={e?.[name]?.message}>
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
        {attrSelect('fabricCountId', 'Fabric count', options.fabricCounts)}
        {attrSelect('colourId', 'Colour', options.attributes.colour)}
        {attrSelect('widthId', 'Width', options.attributes.width)}
        {attrSelect('designId', 'Design', options.attributes.design)}
        {attrSelect('qualityId', 'Quality', options.attributes.quality)}
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {priceInput('retailPrice', 'Retail price')}
        {priceInput('retailMinPrice', 'Retail minimum')}
        {priceInput('wholesalePrice', 'Wholesale price')}
        {priceInput('wholesaleMinPrice', 'Wholesale minimum')}
      </div>
    </fieldset>
  )
}
