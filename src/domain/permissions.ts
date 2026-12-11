/**
 * Role → permission matrix. The database holds the authoritative copy in
 * `public.role_permissions` (seeded by migration 0002) and every RLS policy /
 * RPC checks it server-side. This client copy only drives what the UI shows;
 * hiding a button is never the security boundary.
 * Keep in sync with supabase/migrations/*_roles_permissions.sql (a test checks this).
 */
export const ROLES = ['owner', 'manager', 'cashier', 'warehouse_staff', 'accountant'] as const
export type AppRole = (typeof ROLES)[number]

export const ROLE_LABELS: Record<AppRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  cashier: 'Cashier',
  warehouse_staff: 'Warehouse staff',
  accountant: 'Accountant',
}

export const PERMISSIONS = {
  'settings.view': 'View business settings',
  'settings.manage': 'Change business settings, tax rates and invoice series',
  'users.view': 'View staff users',
  'users.manage': 'Assign roles and activate/deactivate staff',
  'catalog.view': 'View products, variants and prices',
  'catalog.manage': 'Create and edit products, variants and attributes',
  'pricing.manage': 'Change retail/wholesale prices and bulk discount rules',
  'customers.view': 'View customers',
  'customers.manage': 'Create and edit customers and credit terms',
  'suppliers.view': 'View suppliers',
  'suppliers.manage': 'Create and edit suppliers',
  'warehouses.manage': 'Create and edit warehouses and locations',
  'inventory.view': 'View stock, rolls and movements',
  'inventory.receive': 'Receive rolls and piece stock',
  'inventory.adjust': 'Adjust stock and record damage',
  'inventory.transfer': 'Transfer stock between warehouses',
  'sales.view': 'View invoices',
  'sales.create': 'Create sales invoices (POS)',
  'sales.wholesale': 'Bill at wholesale prices',
  'sales.negotiate_price': 'Enter negotiated prices',
  'sales.approve_below_minimum': 'Approve prices below the minimum price',
  'sales.cancel': 'Cancel issued invoices',
  'payments.record': 'Record cash receipts (cashier-attested)',
  'payments.verify': 'Verify non-cash payments against bank/gateway evidence',
  'payments.verify_upi': 'Manually verify or reject UPI payments (bank UTR) — owner and accountant only',
  'credit.view': 'View customer ledgers, dues and interest',
  'credit.manage': 'Post interest, adjustments and allocate payments',
  'reports.view': 'View business analytics',
  'inventory.all_locations': 'See stock at every location',
  'inventory.retail_locations': 'See and sell retail shop stock (all retail locations)',
  'transfers.approve': 'Approve or reject stock transfers and make direct transfers',
  'sales.alternative_source': "Explicitly sell from the other channel's stock (e.g. wholesale from retail)",
  'costs.view': 'View purchase costs and inventory valuation',
  'finance.view_wholesale': 'See wholesale invoices, payments, customer balances, credit and agreed prices',
} as const

export type Permission = keyof typeof PERMISSIONS

const ALL = Object.keys(PERMISSIONS) as Permission[]

export const ROLE_PERMISSIONS: Record<AppRole, readonly Permission[]> = {
  owner: ALL,
  // Managers work at the locations assigned to them (staff_location_access).
  manager: ALL.filter(
    (p) =>
      ![
        'users.manage',
        'settings.manage',
        'sales.alternative_source',
        'inventory.all_locations',
        'inventory.retail_locations',
        // Owner decision 2026-12-11: only the owner and the accountant verify UPI payments.
        'payments.verify_upi',
      ].includes(p),
  ),
  cashier: [
    'catalog.view',
    'customers.view',
    'customers.manage',
    'inventory.view',
    'sales.view',
    'sales.create',
    'sales.negotiate_price',
    'payments.record',
    // No credit.view / finance.view_wholesale: cashiers see retail invoices, payments and customers only (enforced by RLS).
    'inventory.retail_locations',
  ],
  warehouse_staff: [
    'catalog.view',
    'suppliers.view',
    'inventory.view',
    'inventory.receive',
    'inventory.adjust',
    'inventory.transfer',
  ],
  accountant: [
    'settings.view',
    'catalog.view',
    'customers.view',
    'suppliers.view',
    'suppliers.manage',
    'inventory.view',
    'sales.view',
    'payments.record',
    'payments.verify',
    'payments.verify_upi',
    'credit.view',
    'credit.manage',
    'reports.view',
    'inventory.all_locations',
    'costs.view',
    'finance.view_wholesale',
  ],
}

export function hasPermission(role: AppRole | null | undefined, permission: Permission): boolean {
  if (!role) return false
  return ROLE_PERMISSIONS[role].includes(permission)
}

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}
