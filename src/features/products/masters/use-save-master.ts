import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'

import { errorMessage } from '@/data/errors'
import { useOrganizationId } from '@/hooks/use-organization-id'

import { useInvalidateCatalog } from '../queries'

/** Save mutation for a catalogue master: invalidates catalogue + dashboard, toasts, then closes the dialog. */
export function useSaveMaster<T>(save: (organizationId: string, input: T) => Promise<void>, successMessage: string, onDone: () => void) {
  const organizationId = useOrganizationId()
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: (input: T) => save(organizationId, input),
    onSuccess: async () => {
      await invalidate()
      toast.success(successMessage)
      onDone()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
}
