import { Badge } from '@/components/ui/badge'
import type { Customer } from '@/data/models'

import { isRegisteredCustomer } from './customer-schema'

/** "Registered (B2B)" when the customer has a valid GSTIN, else "Unregistered (B2C)". */
export function GstStatusBadge({ customer }: { customer: Pick<Customer, 'gstin'> }) {
  if (isRegisteredCustomer(customer)) {
    return (
      <Badge variant="default" title="GSTIN format and checksum OK — not verified with the GST portal">
        Registered (B2B)
      </Badge>
    )
  }
  if (customer.gstin) {
    // Saved before checksum validation existed; billing refuses B2B until it is corrected.
    return (
      <Badge variant="destructive" title="The saved GSTIN fails the format/checksum check. Edit the customer to correct it.">
        GSTIN invalid
      </Badge>
    )
  }
  return <Badge variant="outline">Unregistered (B2C)</Badge>
}
