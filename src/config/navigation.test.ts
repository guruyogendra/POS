import { describe, expect, it } from 'vitest'

import { hasPermission, ROLES, type AppRole } from '@/domain/permissions'

import { groupNavItems, NAV_ITEMS, visibleNavItems } from './navigation'

const labelsFor = (role: AppRole) => visibleNavItems((p) => hasPermission(role, p)).map((i) => i.label)

describe('navigation', () => {
  it('lists the modules in the agreed order', () => {
    expect(NAV_ITEMS.map((i) => i.label)).toEqual([
      'Dashboard',
      'Retail POS',
      'Wholesale POS',
      'Products',
      'Retail Inventory',
      'Warehouse Inventory',
      'Stock Transfers',
      'Locations',
      'Customers',
      'Suppliers',
      'Purchases',
      'Invoices',
      'Payments',
      'Credit & Dues',
      'Reports',
      'Settings',
    ])
  })

  it('has unique paths', () => {
    expect(new Set(NAV_ITEMS.map((i) => i.path)).size).toBe(NAV_ITEMS.length)
  })

  it('shows everything to the owner', () => {
    expect(labelsFor('owner')).toHaveLength(NAV_ITEMS.length)
  })

  it('keeps a cashier to retail: no warehouse inventory, wholesale POS or transfers', () => {
    const labels = labelsFor('cashier')
    expect(labels).toContain('Retail POS')
    expect(labels).toContain('Retail Inventory')
    expect(labels).not.toContain('Wholesale POS')
    expect(labels).not.toContain('Warehouse Inventory')
    expect(labels).not.toContain('Stock Transfers')
    expect(labels).not.toContain('Settings')
  })

  it('gives warehouse staff stock screens but no billing or accounts', () => {
    const labels = labelsFor('warehouse_staff')
    expect(labels).toEqual(expect.arrayContaining(['Retail Inventory', 'Warehouse Inventory', 'Stock Transfers', 'Suppliers']))
    for (const hidden of ['Retail POS', 'Wholesale POS', 'Invoices', 'Payments', 'Credit & Dues', 'Customers']) expect(labels).not.toContain(hidden)
  })

  it('shows managers both POS screens and accountants neither', () => {
    expect(labelsFor('manager')).toEqual(expect.arrayContaining(['Retail POS', 'Wholesale POS', 'Warehouse Inventory', 'Stock Transfers']))
    const accountant = labelsFor('accountant')
    expect(accountant).not.toContain('Retail POS')
    expect(accountant).not.toContain('Wholesale POS')
    expect(accountant).toEqual(expect.arrayContaining(['Warehouse Inventory', 'Invoices', 'Payments', 'Credit & Dues', 'Reports']))
  })

  it('groups items into contiguous sections without empty groups', () => {
    for (const role of ROLES) {
      const groups = groupNavItems(visibleNavItems((p) => hasPermission(role, p)))
      expect(groups[0]?.section).toBeNull()
      const sections = groups.map((g) => g.section)
      expect(new Set(sections).size).toBe(sections.length)
      expect(groups.every((g) => g.items.length > 0)).toBe(true)
    }
  })
})
