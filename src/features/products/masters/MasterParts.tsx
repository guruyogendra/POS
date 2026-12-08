import { AlertTriangle, Pencil, Plus } from 'lucide-react'
import type { FormEventHandler, ReactNode } from 'react'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { errorMessage } from '@/data/errors'

/** Card wrapper for one masters tab. */
export function MasterCard({
  title,
  description,
  addLabel,
  onAdd,
  readOnlyHint,
  children,
}: {
  title: string
  description: string
  addLabel: string
  /** Undefined when the user cannot edit. */
  onAdd?: () => void
  readOnlyHint?: string
  children: ReactNode
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {description}
          {!onAdd && readOnlyHint && <span className="mt-1 block">{readOnlyHint}</span>}
        </CardDescription>
        {onAdd && (
          <CardAction>
            <Button size="sm" onClick={onAdd}>
              <Plus aria-hidden /> {addLabel}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

export function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick} aria-label={label}>
      <Pencil aria-hidden /> Edit
    </Button>
  )
}

/** Dialog body with a form, server error and Save/Cancel footer. Render inside <Dialog>. */
export function MasterDialog({
  title,
  description,
  onSubmit,
  pending,
  error,
  children,
}: {
  title: string
  description?: string
  onSubmit: FormEventHandler<HTMLFormElement>
  pending: boolean
  error: unknown
  children: ReactNode
}) {
  return (
    <DialogContent className="sm:max-w-lg">
      <form onSubmit={onSubmit} noValidate className="grid gap-4">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        {Boolean(error) && (
          <Alert variant="destructive" role="alert">
            <AlertTriangle aria-hidden />
            <AlertDescription>{errorMessage(error)}</AlertDescription>
          </Alert>
        )}
        <div className="grid gap-4">{children}</div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </DialogClose>
          <Button type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

export function ActiveSwitch({ id, checked, onChange, label = 'Active' }: { id: string; checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  )
}
