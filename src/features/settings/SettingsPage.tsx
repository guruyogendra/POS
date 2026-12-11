import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { Controller, useForm, useWatch, type Control, type UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { PageHeader } from '@/components/common/PageHeader'
import { QueryState } from '@/components/common/QueryState'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import { computeOverdueInterest } from '@/domain/credit'
import { addDays, todayInIndia } from '@/domain/dates'
import { financialYearLabel, financialYearRange } from '@/domain/financial-year'
import { GST_STATES, stateLabel, stateName as gstStateName } from '@/domain/indian-states'
import { paiseToRupees, percentToBp } from '@/domain/money'
import { useAuth } from '@/features/auth/use-auth'
import { RequirePermission } from '@/features/auth/RequirePermission'
import { useOrganizationId } from '@/hooks/use-organization-id'
import { formatCurrency, formatDate } from '@/lib/format'

import { DiscountLimitsCard } from './DiscountLimitsCard'
import { gstinFeedback, isKnownStateCode } from './gst-identity'
import { fromFormValues, previewInvoiceNumber, settingsSchema, toFormValues, type SettingsFormInput, type SettingsFormOutput } from './settings-schema'
import { StaffCard } from './StaffCard'
import { TaxRatesCard } from './TaxRatesCard'
import { UpiSettingsCard } from './UpiSettingsCard'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function SwitchField({ control, name, label, hint, disabled }: { control: Control<SettingsFormInput, unknown, SettingsFormOutput>; name: 'retailPricesIncludeTax' | 'wholesalePricesIncludeTax' | 'roundOffInvoiceTotal' | 'invoiceIncludeFinancialYear' | 'blockCreditWhenOverdue'; label: string; hint?: string; disabled: boolean }) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className="flex items-start justify-between gap-4 rounded-md border p-3">
          <div>
            <label htmlFor={name} className="text-sm font-medium">{label}</label>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
          <Switch id={name} checked={Boolean(field.value)} onCheckedChange={field.onChange} disabled={disabled} />
        </div>
      )}
    />
  )
}

function Section({ title, description, disabled, children }: { title: string; description?: string; disabled?: boolean; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">{children}</fieldset>
      </CardContent>
    </Card>
  )
}

function InterestExample({ control }: { control: Control<SettingsFormInput, unknown, SettingsFormOutput> }) {
  const [rate, grace, days] = useWatch({ control, name: ['overdueInterestRatePercent', 'interestGraceDays', 'defaultCreditDays'] })
  const today = todayInIndia()
  let text = '—'
  try {
    const due = addDays(today, Number(days) || 0)
    const r = computeOverdueInterest({
      amountPaise: 1_000_000,
      dueDate: due,
      payments: [],
      asOf: addDays(due, Number(grace) + 30),
      policy: { annualInterestBp: percentToBp(String(rate)), graceDays: Number(grace) || 0 },
    })
    text = `A ₹10,000 credit bill dated ${formatDate(today)} is due ${formatDate(due)}. If unpaid 30 days after the grace period, interest = ${formatCurrency(paiseToRupees(r.interestPaise))}.`
  } catch {
    /* invalid input — validation messages explain */
  }
  return (
    <Alert className="sm:col-span-2">
      <AlertDescription>
        Simple interest on the unpaid amount, Actual/365 day count, starting after due date + grace days. Partial payments reduce
        the interest-bearing amount from their payment date. Example: {text}
      </AlertDescription>
    </Alert>
  )
}

function InvoicePreview({ control }: { control: Control<SettingsFormInput, unknown, SettingsFormOutput> }) {
  const [invoicePrefix, invoiceNumberPadding, invoiceIncludeFinancialYear, invoiceSeparator, financialYearStartMonth] = useWatch({
    control,
    name: ['invoicePrefix', 'invoiceNumberPadding', 'invoiceIncludeFinancialYear', 'invoiceSeparator', 'financialYearStartMonth'],
  })
  const sample = previewInvoiceNumber({ invoicePrefix, invoiceNumberPadding, invoiceIncludeFinancialYear, invoiceSeparator, financialYearStartMonth })
  return (
    <div className="rounded-md border bg-muted/40 p-3 text-sm sm:col-span-2">
      Next invoice number will look like: <code className="font-semibold">{sample}</code>
      <p className="text-xs text-muted-foreground">GST rules: at most 16 characters; letters, digits, “/” and “-”. Numbering restarts each financial year.</p>
    </div>
  )
}

function FinancialYearInfo({ control }: { control: Control<SettingsFormInput, unknown, SettingsFormOutput> }) {
  const month = Number(useWatch({ control, name: 'financialYearStartMonth' })) || 4
  const label = financialYearLabel(todayInIndia(), month)
  const range = financialYearRange(label, month)
  return (
    <p className="text-sm text-muted-foreground sm:col-span-2">
      Current financial year: <strong>{label}</strong> ({formatDate(range.start)} – {formatDate(range.end)})
    </p>
  )
}

type SettingsForm = UseFormReturn<SettingsFormInput, unknown, SettingsFormOutput>

/** State picker from the GST state list; keeps state_code and state_name consistent. */
function StateSelect({ form, disabled }: { form: SettingsForm; disabled: boolean }) {
  const code = String(useWatch({ control: form.control, name: 'stateCode' }) ?? '')
  const error = form.formState.errors.stateCode?.message
  const unknown = code !== '' && !isKnownStateCode(code)
  return (
    <FormField label="State (GST state code)" htmlFor="stateCode" error={error} hint="Decides CGST+SGST (same state) vs IGST (other state)">
      <NativeSelect
        id="stateCode"
        value={code}
        disabled={disabled}
        aria-invalid={!!error}
        onChange={(e) => {
          const next = e.target.value
          form.setValue('stateCode', next, { shouldDirty: true, shouldValidate: true })
          form.setValue('stateName', gstStateName(next) ?? '', { shouldDirty: true })
        }}
      >
        <option value="">— Select state —</option>
        {unknown && <option value={code}>{code} (not in the GST state list)</option>}
        {GST_STATES.map((s) => (
          <option key={s.code} value={s.code}>{stateLabel(s.code)}</option>
        ))}
      </NativeSelect>
    </FormField>
  )
}

function GstinField({ form }: { form: SettingsForm }) {
  const value = String(useWatch({ control: form.control, name: 'gstin' }) ?? '')
  const error = form.formState.errors.gstin?.message
  const feedback = gstinFeedback(value)
  return (
    <FormField label="GSTIN" htmlFor="gstin" error={error} hint={feedback?.message ?? 'Leave blank if the business is not GST-registered.'}>
      <Input
        id="gstin"
        className="font-mono uppercase"
        maxLength={15}
        autoComplete="off"
        aria-invalid={!!error}
        {...form.register('gstin', { setValueAs: (v: string) => String(v ?? '').toUpperCase() })}
      />
    </FormField>
  )
}

function GstSummary({ form }: { form: SettingsForm }) {
  const [gstin, stateCode] = useWatch({ control: form.control, name: ['gstin', 'stateCode'] })
  const stateError = form.formState.errors.stateCode?.message
  return (
    <div className="grid gap-2 sm:col-span-2">
      <p className="text-sm">
        Business state: <strong>{stateLabel(String(stateCode ?? ''))}</strong>{' '}
        <span className="text-xs text-muted-foreground">(set in Business profile)</span>
      </p>
      {stateError && <p className="text-xs text-destructive">{stateError}</p>}
      {!String(gstin ?? '').trim() && (
        <Alert>
          <AlertDescription>
            No business GSTIN entered: invoices are <strong>not labelled “Tax Invoice”</strong> until the GSTIN is saved here, and bills to
            GST-registered (B2B) customers are blocked until then.
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
}

function BusinessSettingsForm() {
  const api = useApi()
  const orgId = useOrganizationId()
  const { can } = useAuth()
  const canEdit = can('settings.manage')
  const queryClient = useQueryClient()
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.settings.get() })

  const form = useForm<SettingsFormInput, unknown, SettingsFormOutput>({ resolver: zodResolver(settingsSchema) })
  const { register, control, handleSubmit, reset, formState } = form
  useEffect(() => {
    if (settings.data) reset(toFormValues(settings.data))
  }, [settings.data, reset])

  const save = useMutation({
    mutationFn: (values: SettingsFormOutput) => api.settings.update(orgId, fromFormValues(values)),
    onSuccess: async () => {
      toast.success('Settings saved')
      await queryClient.invalidateQueries({ queryKey: ['settings'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const err = (name: keyof SettingsFormInput) => formState.errors[name]?.message
  const onSubmit = handleSubmit((v) => save.mutate(v), () => toast.error('Please fix the highlighted fields'))
  const saveBar = canEdit && (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" onClick={() => settings.data && reset(toFormValues(settings.data))} disabled={!formState.isDirty}>
        Discard changes
      </Button>
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : 'Save settings'}
      </Button>
    </div>
  )

  return (
    <QueryState isLoading={settings.isLoading} error={settings.error} onRetry={() => void settings.refetch()}>
      <form onSubmit={onSubmit} noValidate>
        <div className="grid gap-4">
          {!canEdit && (
            <Alert>
              <AlertDescription>You can view these settings. Only the owner can change them.</AlertDescription>
            </Alert>
          )}
          <Tabs defaultValue="business">
            <TabsList className="flex h-auto flex-wrap">
              <TabsTrigger value="business">Business profile</TabsTrigger>
              <TabsTrigger value="gst">GST</TabsTrigger>
              <TabsTrigger value="invoice">Invoices</TabsTrigger>
              <TabsTrigger value="year">Financial year & currency</TabsTrigger>
              <TabsTrigger value="credit">Credit rules</TabsTrigger>
              <TabsTrigger value="inventory">Inventory</TabsTrigger>
            </TabsList>

            <TabsContent value="business" className="grid gap-4">
              <Section disabled={!canEdit} title="Business profile" description="Printed on invoices. Enter your actual registered details.">
                <FormField label="Legal name" htmlFor="legalName" error={err('legalName')}><Input id="legalName" {...register('legalName')} /></FormField>
                <FormField label="Trade name" htmlFor="tradeName" error={err('tradeName')}><Input id="tradeName" {...register('tradeName')} /></FormField>
                <FormField label="Address line 1" htmlFor="addressLine1" error={err('addressLine1')}><Input id="addressLine1" {...register('addressLine1')} /></FormField>
                <FormField label="Address line 2" htmlFor="addressLine2" error={err('addressLine2')}><Input id="addressLine2" {...register('addressLine2')} /></FormField>
                <FormField label="City" htmlFor="city" error={err('city')}><Input id="city" {...register('city')} /></FormField>
                <StateSelect form={form} disabled={!canEdit} />
                <FormField label="PIN code" htmlFor="pincode" error={err('pincode')}><Input id="pincode" inputMode="numeric" maxLength={6} {...register('pincode')} /></FormField>
                <FormField label="Phone" htmlFor="phone" error={err('phone')}><Input id="phone" {...register('phone')} /></FormField>
                <FormField label="Email" htmlFor="email" error={err('email')}><Input id="email" type="email" {...register('email')} /></FormField>
              </Section>
              {saveBar}
            </TabsContent>

            <TabsContent value="gst" className="grid gap-4">
              <Section
                disabled={!canEdit}
                title="GST registration"
                description="The GSTIN is checked for format and checksum only. This does NOT verify that it is active on the GST portal."
              >
                <GstinField form={form} />
                <FormField label="PAN" htmlFor="pan" error={err('pan')} hint="Optional. Must equal characters 3–12 of the GSTIN when both are given.">
                  <Input id="pan" className="font-mono uppercase" maxLength={10} autoComplete="off" {...register('pan', { setValueAs: (v: string) => String(v ?? '').toUpperCase() })} />
                </FormField>
                <GstSummary form={form} />
              </Section>
              <Section
                disabled={!canEdit}
                title="Are selling prices GST-inclusive?"
                description="Set separately for each channel. Applies to new bills only; issued invoices are never recalculated."
              >
                <SwitchField
                  control={control}
                  name="retailPricesIncludeTax"
                  label="Retail prices include GST"
                  hint="On (default): the customer pays the shelf price; the invoice extracts the taxable value and GST from it. Off: GST is added on top of the retail price."
                  disabled={!canEdit}
                />
                <SwitchField
                  control={control}
                  name="wholesalePricesIncludeTax"
                  label="Wholesale prices include GST"
                  hint="Off (default): GST is added on top of the wholesale price. On: wholesale prices already include GST and the invoice extracts it."
                  disabled={!canEdit}
                />
              </Section>
              {saveBar}
            </TabsContent>

            <TabsContent value="invoice" className="grid gap-4">
              <Section disabled={!canEdit} title="Invoice numbering & layout">
                <FormField label="Prefix" htmlFor="invoicePrefix" error={err('invoicePrefix')} hint="1–8 letters/digits">
                  <Input id="invoicePrefix" maxLength={8} {...register('invoicePrefix')} />
                </FormField>
                <FormField label="Number padding (digits)" htmlFor="invoiceNumberPadding" error={err('invoiceNumberPadding')}>
                  <Input id="invoiceNumberPadding" type="number" min={1} max={10} {...register('invoiceNumberPadding')} />
                </FormField>
                <FormField label="Separator" htmlFor="invoiceSeparator" error={err('invoiceSeparator')}>
                  <NativeSelect id="invoiceSeparator" {...register('invoiceSeparator')}>
                    <option value="/">/ (slash)</option>
                    <option value="-">- (hyphen)</option>
                  </NativeSelect>
                </FormField>
                <div className="grid gap-2">
                  <SwitchField control={control} name="invoiceIncludeFinancialYear" label="Include financial year" hint="e.g. INV/26-27/00001" disabled={!canEdit} />
                  <SwitchField
                    control={control}
                    name="roundOffInvoiceTotal"
                    label="Round invoice total to the nearest rupee"
                    hint="OFF by owner decision (exact paise): ₹450.75 stays ₹450.75 on the invoice, the UPI QR and the receipt. Turning it on would round totals and show a round-off line."
                    disabled={!canEdit}
                  />
                </div>
                <InvoicePreview control={control} />
                <FormField label="Terms printed on invoices" htmlFor="invoiceTerms" error={err('invoiceTerms')} className="sm:col-span-2">
                  <Textarea id="invoiceTerms" rows={3} {...register('invoiceTerms')} />
                </FormField>
              </Section>
              {saveBar}
            </TabsContent>

            <TabsContent value="year" className="grid gap-4">
              <Section disabled={!canEdit} title="Financial year & currency">
                <FormField label="Financial year starts in" htmlFor="financialYearStartMonth" error={err('financialYearStartMonth')} hint="India: April">
                  <NativeSelect id="financialYearStartMonth" {...register('financialYearStartMonth')}>
                    {MONTHS.map((m, i) => (
                      <option key={m} value={i + 1}>{m}</option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField label="Currency" htmlFor="currencyCode" error={err('currencyCode')} hint="Amounts are displayed in Indian format">
                  <Input id="currencyCode" maxLength={3} className="uppercase" {...register('currencyCode')} />
                </FormField>
                <FinancialYearInfo control={control} />
              </Section>
              {saveBar}
            </TabsContent>

            <TabsContent value="credit" className="grid gap-4">
              <Section disabled={!canEdit} title="Customer credit rules" description="Defaults for credit sales. Individual customers can override credit days and interest rate.">
                <FormField label="Default credit period (days)" htmlFor="defaultCreditDays" error={err('defaultCreditDays')}>
                  <Input id="defaultCreditDays" type="number" min={0} {...register('defaultCreditDays')} />
                </FormField>
                <FormField label="Overdue interest (% per annum)" htmlFor="overdueInterestRatePercent" error={err('overdueInterestRatePercent')}>
                  <Input id="overdueInterestRatePercent" type="number" step="0.01" min={0} {...register('overdueInterestRatePercent')} />
                </FormField>
                <FormField label="Grace days after due date" htmlFor="interestGraceDays" error={err('interestGraceDays')}>
                  <Input id="interestGraceDays" type="number" min={0} {...register('interestGraceDays')} />
                </FormField>
                <SwitchField control={control} name="blockCreditWhenOverdue" label="Block new credit while overdue" hint="Credit sales are refused if the customer has overdue invoices" disabled={!canEdit} />
                <InterestExample control={control} />
              </Section>
              {saveBar}
            </TabsContent>

            <TabsContent value="inventory" className="grid gap-4">
              <Section disabled={!canEdit} title="Roll inventory">
                <FormField label="Remnant threshold (meters)" htmlFor="remnantThresholdMeters" error={err('remnantThresholdMeters')} hint="Rolls shorter than this are marked as remnants. Leave blank to disable.">
                  <Input id="remnantThresholdMeters" inputMode="decimal" {...register('remnantThresholdMeters')} />
                </FormField>
                <FormField
                  label="Monthly replenishment reminder (day of month)"
                  htmlFor="replenishmentDayOfMonth"
                  error={err('replenishmentDayOfMonth')}
                  hint="Optional. Shows a reminder to transfer stock from the warehouse to the retail shop. Nothing moves automatically."
                >
                  <Input id="replenishmentDayOfMonth" inputMode="numeric" maxLength={2} {...register('replenishmentDayOfMonth')} />
                </FormField>
              </Section>
              {saveBar}
            </TabsContent>
          </Tabs>
        </div>
      </form>
    </QueryState>
  )
}

export function SettingsPage() {
  const { can } = useAuth()
  return (
    <RequirePermission anyOf={['settings.view', 'users.view']}>
      <PageHeader title="Settings" description="Business profile, GST, invoices, credit rules, discounts and staff." />
      <div className="grid gap-6">
        {can('settings.view') && <BusinessSettingsForm />}
        {can('settings.view') && <UpiSettingsCard />}
        {can('settings.view') && <TaxRatesCard />}
        {can('settings.view') && <DiscountLimitsCard />}
        {can('users.view') && <StaffCard />}
      </div>
    </RequirePermission>
  )
}
