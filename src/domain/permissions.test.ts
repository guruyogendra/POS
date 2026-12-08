import { describe, expect, it } from 'vitest'

import { PERMISSIONS, ROLES, ROLE_PERMISSIONS, hasPermission, isAppRole, type Permission } from './permissions'

describe('role permissions', () => {
  it('gives the owner every permission', () => {
    expect(ROLE_PERMISSIONS.owner).toHaveLength(Object.keys(PERMISSIONS).length)
  })

  it('only references known permissions', () => {
    for (const role of ROLES) {
      for (const p of ROLE_PERMISSIONS[role]) expect(PERMISSIONS).toHaveProperty(p)
    }
  })

  it('enforces separation of duties', () => {
    expect(hasPermission('cashier', 'sales.create')).toBe(true)
    expect(hasPermission('cashier', 'payments.verify')).toBe(false)
    expect(hasPermission('cashier', 'pricing.manage')).toBe(false)
    expect(hasPermission('cashier', 'sales.approve_below_minimum')).toBe(false)
    expect(hasPermission('warehouse_staff', 'sales.create')).toBe(false)
    expect(hasPermission('warehouse_staff', 'inventory.adjust')).toBe(true)
    expect(hasPermission('accountant', 'payments.verify')).toBe(true)
    expect(hasPermission('accountant', 'inventory.adjust')).toBe(false)
    expect(hasPermission('manager', 'users.manage')).toBe(false)
    expect(hasPermission('owner', 'users.manage')).toBe(true)
  })

  it('denies everything without a role', () => {
    expect(hasPermission(null, 'catalog.view' as Permission)).toBe(false)
    expect(isAppRole('owner')).toBe(true)
    expect(isAppRole('admin')).toBe(false)
  })
})
