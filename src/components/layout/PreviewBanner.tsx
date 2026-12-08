import { FlaskConical } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'

/**
 * Shown on every page in the development preview so sample data is never
 * mistaken for real business records.
 */
export function PreviewBanner() {
  const [busy, setBusy] = useState(false)
  const reset = async () => {
    if (!window.confirm('Reset all preview data in this browser? (Only affects the development preview.)')) return
    setBusy(true)
    // DEV guard lets production builds drop the preview module entirely.
    if (import.meta.env.DEV) {
      const { resetPreviewData } = await import('@/preview')
      resetPreviewData()
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-xs text-amber-900">
      <FlaskConical className="size-4" aria-hidden />
      <strong>DEVELOPMENT PREVIEW</strong>
      <span>Sample data stored in this browser — not real business records, not connected to Supabase.</span>
      <Button size="xs" variant="outline" className="ml-auto h-6" disabled={busy} onClick={() => void reset()}>
        Reset preview data
      </Button>
    </div>
  )
}
