import { useMutation } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { FormField } from '@/components/common/FormField'
import { NativeSelect } from '@/components/common/NativeSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useApi } from '@/data/api-context'
import { errorMessage } from '@/data/errors'
import type { UomKind } from '@/data/models'
import { formatStock } from '@/lib/format'

import { locationLabel } from './channels'
import { meterError, piecesError, useActiveMyLocations, useInvalidateStock } from './queries'
import { FormError } from './ui'
import { VariantPicker } from './VariantPicker'

/** A known variant × location (from a stock or low-stock row). */
export interface ReorderTarget {
  variantId: string
  sku: string
  productName: string
  uom: UomKind
  warehouseId: string
  locationName: string
  current: number | null
}

/** `target = 'new'` lets the user choose the location and product. */
export function ReorderLevelDialog({ target, onClose }: { target: ReorderTarget | 'new' | null; onClose: () => void }) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {target && (
          <ReorderForm key={target === 'new' ? 'new' : `${target.variantId}:${target.warehouseId}`} target={target === 'new' ? null : target} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ReorderForm({ target, onClose }: { target: ReorderTarget | null; onClose: () => void }) {
  const api = useApi()
  const invalidate = useInvalidateStock()
  const locations = useActiveMyLocations()
  const [warehouseId, setWarehouseId] = useState(target?.warehouseId ?? '')
  const [uom, setUom] = useState<UomKind>(target?.uom ?? 'piece')
  const [variantId, setVariantId] = useState(target?.variantId ?? '')
  const [value, setValue] = useState(target?.current ? String(target.current) : '')
  const [error, setError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: (min: number | null) => api.reorder.set(variantId, warehouseId, min),
    onSuccess: async (_r, min) => {
      toast.success(min === null ? 'Reorder level removed' : 'Reorder level saved')
      await invalidate()
      onClose()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const submit = (e: FormEvent, remove = false) => {
    e.preventDefault()
    setError(null)
    if (!warehouseId) return setError('Choose a location')
    if (!variantId) return setError('Choose a product')
    if (remove) return mutation.mutate(null)
    const err = uom === 'meter' ? meterError(value) : piecesError(value)
    if (err) return setError(`Minimum quantity: ${err}`)
    mutation.mutate(Number(value.trim()))
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Set reorder level</DialogTitle>
        <DialogDescription>
          {target
            ? `${target.productName} · ${target.sku} · ${target.locationName}`
            : 'When stock at the location falls below this minimum, the item appears under Low stock.'}
        </DialogDescription>
      </DialogHeader>
      {!target && (
        <>
          <FormField label="Location" htmlFor="rl-location">
            <NativeSelect id="rl-location" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              <option value="">Select…</option>
              {locations.data?.map((w) => (
                <option key={w.id} value={w.id}>
                  {locationLabel(w)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Unit" htmlFor="rl-uom">
            <NativeSelect
              id="rl-uom"
              value={uom}
              onChange={(e) => {
                setUom(e.target.value as UomKind)
                setVariantId('')
              }}
            >
              <option value="piece">Pieces</option>
              <option value="meter">Meters (fabric)</option>
            </NativeSelect>
          </FormField>
          <FormField label="Product" htmlFor="rl-variant">
            <VariantPicker key={uom} id="rl-variant" uom={uom} value={variantId} onChange={(i) => setVariantId(i?.variantId ?? '')} />
          </FormField>
        </>
      )}
      {target && (
        <p className="text-sm">
          Current reorder level:{' '}
          <strong className="tabular-nums">{target.current === null ? 'not set' : formatStock(target.current, target.uom)}</strong>
        </p>
      )}
      <FormField label={`Minimum quantity (${uom === 'meter' ? 'm' : 'pcs'})`} htmlFor="rl-min">
        <Input id="rl-min" inputMode={uom === 'meter' ? 'decimal' : 'numeric'} autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
      </FormField>
      <FormError message={error} />
      <DialogFooter>
        {target?.current != null && (
          <Button type="button" variant="ghost" className="sm:mr-auto" disabled={mutation.isPending} onClick={(e) => submit(e, true)}>
            Remove level
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}
