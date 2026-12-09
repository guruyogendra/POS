import {
  ArrowLeftRight,
  BarChart3,
  CreditCard,
  FileText,
  LayoutDashboard,
  type LucideIcon,
  MapPin,
  Package,
  ReceiptIndianRupee,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Store,
  Truck,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react'

import type { Permission } from '@/domain/permissions'

export const NAV_SECTIONS = ['Sales', 'Stock', 'Parties', 'Accounts', 'Admin'] as const
export type NavSection = (typeof NAV_SECTIONS)[number]

export type NavItem = {
  path: string
  label: string
  icon: LucideIcon
  description: string
  /** Roadmap phase (see docs/ROADMAP.md). */
  phase: number
  /** Shown when the user has ANY of these permissions (empty = everyone). UI only — the DB enforces access. */
  anyOf: Permission[]
  /** Sidebar group heading (none = top of the sidebar). */
  section?: NavSection
  /** Not implemented yet: renders a "planned" placeholder. */
  planned?: boolean
}

/**
 * Permissions that imply access to wholesale-warehouse stock. A cashier (retail
 * shop only) has none of them. UI visibility only — RLS on stock tables and
 * staff_location_access decide which rows are actually returned.
 */
const WAREHOUSE_STOCK: Permission[] = ['inventory.all_locations', 'inventory.receive', 'inventory.transfer', 'transfers.approve']

/** Who can open Stock Transfers (sidebar and route). The database enforces the workflow itself. */
export const STOCK_TRANSFER_PERMISSIONS: Permission[] = ['inventory.transfer', 'transfers.approve', 'inventory.all_locations']

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, description: 'Overview.', phase: 0, anyOf: [] },
  // Sales
  { path: '/pos/retail', label: 'Retail POS', icon: ShoppingBag, description: 'Retail counter billing from shop stock.', phase: 3, anyOf: ['sales.create'], section: 'Sales' },
  { path: '/pos/wholesale', label: 'Wholesale POS', icon: ReceiptIndianRupee, description: 'Wholesale billing from warehouse stock.', phase: 3, anyOf: ['sales.wholesale'], section: 'Sales' },
  // Stock
  { path: '/products', label: 'Products', icon: Package, description: 'Textile catalogue: fabrics, counts, variants and prices.', phase: 1, anyOf: ['catalog.view'], section: 'Stock' },
  { path: '/inventory/retail', label: 'Retail Inventory', icon: Store, description: 'Retail shop stock, receiving, adjustments, movements and low stock.', phase: 2, anyOf: ['inventory.view'], section: 'Stock' },
  { path: '/inventory/warehouse', label: 'Warehouse Inventory', icon: Warehouse, description: 'Warehouse stock, receiving, adjustments, movements and low stock.', phase: 2, anyOf: WAREHOUSE_STOCK, section: 'Stock' },
  { path: '/inventory/transfers', label: 'Stock Transfers', icon: ArrowLeftRight, description: 'Request, approve, dispatch and receive stock transfers.', phase: 2, anyOf: STOCK_TRANSFER_PERMISSIONS, section: 'Stock' },
  { path: '/warehouses', label: 'Locations', icon: MapPin, description: 'Warehouses and retail shop locations.', phase: 2, anyOf: ['inventory.view', 'warehouses.manage'], section: 'Stock' },
  // Parties
  { path: '/customers', label: 'Customers', icon: Users, description: 'Customers, credit terms and ledgers.', phase: 4, anyOf: ['customers.view'], section: 'Parties' },
  { path: '/suppliers', label: 'Suppliers', icon: Truck, description: 'Supplier master.', phase: 6, anyOf: ['suppliers.view'], section: 'Parties' },
  { path: '/purchases', label: 'Purchases', icon: ShoppingCart, description: 'Purchase orders, goods receipt and purchase bills.', phase: 6, anyOf: ['suppliers.view'], section: 'Parties', planned: true },
  // Accounts
  { path: '/invoices', label: 'Invoices', icon: FileText, description: 'Issued invoices, preview and cancellation.', phase: 3, anyOf: ['sales.view', 'credit.view'], section: 'Accounts' },
  { path: '/payments', label: 'Payments', icon: Wallet, description: 'Receipts and payment verification.', phase: 5, anyOf: ['payments.record', 'payments.verify', 'credit.view'], section: 'Accounts' },
  { path: '/credit', label: 'Credit & Dues', icon: CreditCard, description: 'Receivables, due dates, overdue interest.', phase: 4, anyOf: ['credit.view'], section: 'Accounts' },
  // Admin
  { path: '/reports', label: 'Reports', icon: BarChart3, description: 'Inventory reports: retail vs warehouse stock, low stock, transfers, adjustments, valuation.', phase: 7, anyOf: ['reports.view', 'inventory.view'], section: 'Admin' },
  { path: '/settings', label: 'Settings', icon: Settings, description: 'Business profile, GST, invoices, credit rules, staff.', phase: 1, anyOf: ['settings.view', 'users.view'], section: 'Admin' },
]

/** Permissions for the warehouse inventory page (shared with its route guard). */
export const WAREHOUSE_INVENTORY_PERMISSIONS: Permission[] = WAREHOUSE_STOCK

export function visibleNavItems(can: (p: Permission) => boolean): NavItem[] {
  return NAV_ITEMS.filter((item) => item.anyOf.length === 0 || item.anyOf.some(can))
}

/** Visible items grouped for the sidebar, keeping NAV_ITEMS order; empty groups are dropped. */
export function groupNavItems(items: readonly NavItem[]): { section: NavSection | null; items: NavItem[] }[] {
  const groups: { section: NavSection | null; items: NavItem[] }[] = []
  for (const item of items) {
    const section = item.section ?? null
    const last = groups.at(-1)
    if (last && last.section === section) last.items.push(item)
    else groups.push({ section, items: [item] })
  }
  return groups
}
