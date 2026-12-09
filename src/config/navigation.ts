import {
  BarChart3,
  Boxes,
  CreditCard,
  FileText,
  LayoutDashboard,
  type LucideIcon,
  Package,
  ReceiptIndianRupee,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react'

import type { Permission } from '@/domain/permissions'

export type NavItem = {
  path: string
  label: string
  icon: LucideIcon
  description: string
  /** Roadmap phase (see docs/ROADMAP.md). */
  phase: number
  /** Shown when the user has ANY of these permissions (empty = everyone). UI only — the DB enforces access. */
  anyOf: Permission[]
  /** Not implemented yet: renders a "planned" placeholder. */
  planned?: boolean
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, description: 'Overview.', phase: 0, anyOf: [] },
  { path: '/pos', label: 'Billing / POS', icon: ReceiptIndianRupee, description: 'Retail and wholesale billing with GST.', phase: 3, anyOf: ['sales.create'] },
  { path: '/invoices', label: 'Invoices', icon: FileText, description: 'Issued invoices, preview and cancellation.', phase: 3, anyOf: ['sales.view', 'credit.view'] },
  { path: '/products', label: 'Products', icon: Package, description: 'Textile catalogue: fabrics, counts, variants and prices.', phase: 1, anyOf: ['catalog.view'] },
  { path: '/inventory', label: 'Inventory', icon: Boxes, description: 'Rolls, meter and piece stock, movements, transfers.', phase: 2, anyOf: ['inventory.view'] },
  { path: '/warehouses', label: 'Locations', icon: Warehouse, description: 'Warehouses and retail shop locations.', phase: 2, anyOf: ['inventory.view', 'warehouses.manage'] },
  { path: '/customers', label: 'Customers', icon: Users, description: 'Customers, credit terms and ledgers.', phase: 4, anyOf: ['customers.view'] },
  { path: '/credit', label: 'Credit & dues', icon: CreditCard, description: 'Receivables, due dates, overdue interest.', phase: 4, anyOf: ['credit.view'] },
  { path: '/payments', label: 'Payments', icon: Wallet, description: 'Receipts and payment verification.', phase: 5, anyOf: ['payments.record', 'payments.verify', 'credit.view'] },
  { path: '/suppliers', label: 'Suppliers', icon: Truck, description: 'Supplier master.', phase: 6, anyOf: ['suppliers.view'] },
  { path: '/purchases', label: 'Purchases', icon: ShoppingCart, description: 'Purchase orders, goods receipt and purchase bills.', phase: 6, anyOf: ['suppliers.view'], planned: true },
  { path: '/reports', label: 'Reports', icon: BarChart3, description: 'Inventory reports: retail vs warehouse stock, low stock, transfers, adjustments, valuation.', phase: 7, anyOf: ['reports.view', 'inventory.view'] },
  { path: '/settings', label: 'Settings', icon: Settings, description: 'Business profile, GST, invoices, credit rules, staff.', phase: 1, anyOf: ['settings.view', 'users.view'] },
]

export function visibleNavItems(can: (p: Permission) => boolean): NavItem[] {
  return NAV_ITEMS.filter((item) => item.anyOf.length === 0 || item.anyOf.some(can))
}
