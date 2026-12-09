import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuth } from '@/features/auth/use-auth'
import { formatCurrency } from '@/lib/format'

import { InvoiceDocument } from './InvoiceDocument'
import type { PosSession } from './use-pos-session'

export function InvoicePreviewDialog({ session: s }: { session: PosSession }) {
  const { isPreview } = useAuth()
  return (
    <Dialog open={s.previewOpen} onOpenChange={s.setPreviewOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{s.channel === 'retail' ? 'Retail invoice preview' : 'Wholesale invoice preview'}</DialogTitle>
          <DialogDescription>
            Check the invoice. On save the server re-reads prices and GST rates, recalculates every amount, assigns the invoice number and deducts stock
            atomically.
          </DialogDescription>
        </DialogHeader>
        {s.previewDetail && <InvoiceDocument invoice={s.previewDetail} settings={s.settings.data ?? null} mode="preview" devPreview={isPreview} />}
        <DialogFooter>
          <Button variant="ghost" onClick={() => s.setPreviewOpen(false)}>
            Back to cart
          </Button>
          <Button disabled={!s.canSave || s.save.isPending} onClick={() => s.save.mutate()}>
            {s.save.isPending ? 'Saving…' : `Save invoice · ${formatCurrency(s.grandTotal)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
