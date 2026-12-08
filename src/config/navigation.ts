import {
  BarChart3,
  Boxes,
  CreditCard,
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

export type NavItem = {
  path: string
  label: string
  icon: LucideIcon
  description: string
  /** Roadmap phase in which the module is built (see docs/ROADMAP.md). */
  phase: number
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, description: 'Overview and system status.', phase: 0 },
  { path: '/billing', label: 'Billing / POS', icon: ReceiptIndianRupee, description: 'Retail and wholesale billing, GST invoices, discounts and negotiated pricing.', phase: 3 },
  { path: '/products', label: 'Products', icon: Package, description: 'Textile catalog: fabrics, counts, variants and retail/wholesale prices.', phase: 1 },
  { path: '/inventory', label: 'Inventory', icon: Boxes, description: 'Individual fabric roll tracking, meter and piece stock, stock movements.', phase: 2 },
  { path: '/warehouses', label: 'Warehouses', icon: Warehouse, description: 'Multiple warehouses and stock transfers.', phase: 2 },
  { path: '/customers', label: 'Customers', icon: Users, description: 'Customer master, customer ledger and statements.', phase: 4 },
  { path: '/credit', label: 'Credit', icon: CreditCard, description: 'Credit sales, due dates, overdue tracking and interest.', phase: 4 },
  { path: '/payments', label: 'Payments', icon: Wallet, description: 'Cash/UPI receipts, UPI dynamic QR with server-verified confirmation.', phase: 5 },
  { path: '/purchases', label: 'Purchases', icon: ShoppingCart, description: 'Purchase orders, goods receipt and purchase bills.', phase: 6 },
  { path: '/suppliers', label: 'Suppliers', icon: Truck, description: 'Supplier master and supplier ledger.', phase: 6 },
  { path: '/reports', label: 'Analytics', icon: BarChart3, description: 'Sales, stock, receivables and profitability analytics.', phase: 7 },
  { path: '/settings', label: 'Settings', icon: Settings, description: 'Business profile, GST registration, tax rates, users and roles.', phase: 1 },
]
