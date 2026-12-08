import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { Customer } from '@/data/models'
import { useAuth } from '@/features/auth/use-auth'
import { useOrganizationId } from '@/hooks/use-organization-id'

import { customerSchema, customerToForm, formToCustomerInput, type CustomerFormValues } from './customer-schema'
import { useBusinessSettings, useInvalidateCreditData } from './queries'
import { NativeSelect } from './shared'

export function CustomerFormDialog({
  open,
  onOpenChange,
  customer,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null = create a new customer. */
  customer: Customer | null
  onSaved?: (id: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{customer ? `Edit ${customer.name}` : 'Add customer'}</DialogTitle>
          <DialogDescription>Customer master details. GST state code decides the place of supply on invoices.</DialogDescription>
        </DialogHeader>
        {/* Keyed so the form resets whenever a different customer is opened. */}
        {open && <CustomerForm key={customer?.id ?? 'new'} customer={customer} onDone={(id) => { onOpenChange(false); onSaved?.(id) }} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function CustomerForm({ customer, onDone, onCancel }: { customer: Customer | null; onDone: (id: string) => void; onCancel: () => void }) {
  const api = useApi()
  const orgId = useOrganizationId()
  const { can } = useAuth()
  const canManageCredit = can('credit.manage')
  const settings = useBusinessSettings()
  const invalidate = useInvalidateCreditData()

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<CustomerFormValues>({ resolver: zodResolver(customerSchema), defaultValues: customerToForm(customer) })
  const creditAllowed = useWatch({ control, name: 'creditAllowed' })

  const save = useMutation({
    mutationFn: (values: CustomerFormValues) => api.customers.save(orgId, formToCustomerInput(values, customer, canManageCredit)),
    onSuccess: async (id) => {
      toast.success(customer ? 'Customer updated' : 'Customer added')
      await invalidate()
      onDone(id)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const creditDisabled = !canManageCredit
  const defaults = settings.data

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} className="grid gap-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Customer type" htmlFor="customerType" error={errors.customerType?.message}>
          <NativeSelect id="customerType" {...register('customerType')}>
            <option value="retail">Retail</option>
            <option value="wholesale">Wholesale</option>
          </NativeSelect>
        </FormField>
        <FormField label="Name *" htmlFor="name" error={errors.name?.message}>
          <Input id="name" autoComplete="off" aria-invalid={!!errors.name} {...register('name')} />
        </FormField>
        <FormField label="Business name" htmlFor="businessName" error={errors.businessName?.message}>
          <Input id="businessName" {...register('businessName')} />
        </FormField>
        <FormField label="GSTIN" htmlFor="gstin" error={errors.gstin?.message} hint="Optional. 15 characters; stored in upper case.">
          <Input id="gstin" className="uppercase" maxLength={15} aria-invalid={!!errors.gstin} {...register('gstin')} />
        </FormField>
        <FormField label="Phone" htmlFor="phone" error={errors.phone?.message}>
          <Input id="phone" type="tel" aria-invalid={!!errors.phone} {...register('phone')} />
        </FormField>
        <FormField label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" aria-invalid={!!errors.email} {...register('email')} />
        </FormField>
        <FormField label="Address line 1" htmlFor="addressLine1" className="sm:col-span-2">
          <Input id="addressLine1" {...register('addressLine1')} />
        </FormField>
        <FormField label="Address line 2" htmlFor="addressLine2" className="sm:col-span-2">
          <Input id="addressLine2" {...register('addressLine2')} />
        </FormField>
        <FormField label="City" htmlFor="city">
          <Input id="city" {...register('city')} />
        </FormField>
        <FormField label="State" htmlFor="stateName">
          <Input id="stateName" {...register('stateName')} />
        </FormField>
        <FormField
          label="GST state code"
          htmlFor="stateCode"
          error={errors.stateCode?.message}
          hint="2 digits (place of supply). Taken from the GSTIN if left blank."
        >
          <Input id="stateCode" inputMode="numeric" maxLength={2} aria-invalid={!!errors.stateCode} {...register('stateCode')} />
        </FormField>
        <FormField label="PIN code" htmlFor="pincode" error={errors.pincode?.message}>
          <Input id="pincode" inputMode="numeric" maxLength={6} aria-invalid={!!errors.pincode} {...register('pincode')} />
        </FormField>
        <FormField label="Notes" htmlFor="notes" error={errors.notes?.message} className="sm:col-span-2">
          <Textarea id="notes" rows={2} {...register('notes')} />
        </FormField>
        <div className="flex items-center gap-2 sm:col-span-2">
          <input id="isActive" type="checkbox" className="size-4 accent-primary" {...register('isActive')} />
          <Label htmlFor="isActive">Active (inactive customers are hidden from billing)</Label>
        </div>
      </div>

      <fieldset className="grid gap-4 rounded-lg border p-4" disabled={creditDisabled} aria-describedby="credit-help">
        <legend className="px-1 text-sm font-medium">Credit terms</legend>
        <p id="credit-help" className="-mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
          {creditDisabled ? (
            <>
              <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
              Only users with credit management permission (owner, manager, accountant) can grant or change credit.
            </>
          ) : (
            'Leave days / interest blank to follow the business defaults from Settings.'
          )}
        </p>
        <div className="flex items-center gap-2">
          <input id="creditAllowed" type="checkbox" className="size-4 accent-primary" {...register('creditAllowed')} />
          <Label htmlFor="creditAllowed">Allow credit sales</Label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="Credit limit (₹)" htmlFor="creditLimit" error={errors.creditLimit?.message} hint="Blank = no limit">
            <Input id="creditLimit" inputMode="decimal" readOnly={!creditAllowed} className={creditAllowed ? undefined : 'opacity-60'} {...register('creditLimit')} />
          </FormField>
          <FormField
            label="Credit days"
            htmlFor="creditDays"
            error={errors.creditDays?.message}
            hint={defaults ? `Blank = default (${defaults.defaultCreditDays} days)` : 'Blank = business default'}
          >
            <Input id="creditDays" inputMode="numeric" readOnly={!creditAllowed} className={creditAllowed ? undefined : 'opacity-60'} {...register('creditDays')} />
          </FormField>
          <FormField
            label="Interest % p.a."
            htmlFor="interestRatePercent"
            error={errors.interestRatePercent?.message}
            hint={defaults ? `Blank = default (${defaults.overdueInterestRatePercent}% p.a.)` : 'Blank = business default'}
          >
            <Input id="interestRatePercent" inputMode="decimal" readOnly={!creditAllowed} className={creditAllowed ? undefined : 'opacity-60'} {...register('interestRatePercent')} />
          </FormField>
        </div>
      </fieldset>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : customer ? 'Save changes' : 'Add customer'}
        </Button>
      </DialogFooter>
    </form>
  )
}
