import type { AppRole } from '@/domain/permissions'

/** Preview-only login choices (mirrors src/preview/seed.ts; no secrets, no real accounts). */
export const PREVIEW_LOGINS: { email: string; role: AppRole }[] = [
  { email: 'owner@preview.local', role: 'owner' },
  { email: 'manager@preview.local', role: 'manager' },
  { email: 'cashier@preview.local', role: 'cashier' },
  { email: 'warehouse@preview.local', role: 'warehouse_staff' },
  { email: 'accountant@preview.local', role: 'accountant' },
]
