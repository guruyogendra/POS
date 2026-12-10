/**
 * Exercises the ERP API layer (src/data/erp-api.ts) end-to-end against the
 * real migrations running in PGlite, through the same DbPort adapter used by
 * the development preview. NOT a test against hosted Supabase.
 */
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { AuthPort, SessionUser } from '../../src/data/auth-port'
import { createErpApi, type ErpApi } from '../../src/data/erp-api'
import { createPglitePort, PREVIEW_PARSERS } from '../../src/preview/pglite-port'
import { PREVIEW_USERS, seedPreviewData } from '../../src/preview/seed'
import { migrationFiles } from './pglite-harness'

let db: PGlite
let current: SessionUser | null = null
let api: ErpApi

const signInAs = (role: (typeof PREVIEW_USERS)[number]['role']) => {
  const u = PREVIEW_USERS.find((x) => x.role === role)!
  current = { userId: u.id, email: u.email }
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm }, parsers: PREVIEW_PARSERS })
  await db.exec(readFileSync(path.resolve(import.meta.dirname, 'supabase-shim.sql'), 'utf8'))
  for (const f of migrationFiles()) await db.exec(readFileSync(f, 'utf8'))
  await seedPreviewData(db)
  const auth: AuthPort = {
    kind: 'preview',
    getSession: async () => current,
    onChange: () => () => undefined,
    signInWithPassword: async () => undefined,
    signOut: async () => {
      current = null
    },
  }
  api = createErpApi(createPglitePort(db, () => current?.userId ?? null), auth)
})

afterAll(async () => {
  await db?.close()
})

describe('ERP API on PGlite (preview seed)', () => {
  it('loads profiles with role permissions', async () => {
    signInAs('cashier')
    const p = await api.profile.load()
    expect(p?.role).toBe('cashier')
    expect(p?.permissions).toContain('sales.create')
    expect(p?.permissions).not.toContain('settings.manage')
    current = null
    expect(await api.profile.load()).toBeNull()
  })

  it('reads settings with defaults and numeric types', async () => {
    signInAs('owner')
    const s = await api.settings.get()
    expect(s.defaultCreditDays).toBe(90)
    expect(s.overdueInterestRatePercent).toBe(18)
    expect(s.remnantThresholdMeters).toBe(2)
  })

  it('lets only the owner update settings', async () => {
    signInAs('owner')
    const p = (await api.profile.load())!
    const s = await api.settings.get()
    await api.settings.update(p.organizationId, { ...s, interestGraceDays: 3 })
    expect((await api.settings.get()).interestGraceDays).toBe(3)
    signInAs('cashier')
    await expect(api.settings.update(p.organizationId, { ...s, interestGraceDays: 9 })).rejects.toThrow(/permission/)
  })

  it('searches and filters the catalogue', async () => {
    signInAs('cashier')
    const all = await api.catalog.listItems()
    expect(all.length).toBe(6)
    const cotton = await api.catalog.listItems({ search: 'cotton' })
    expect(cotton.map((c) => c.sku).sort()).toEqual(['SMP-COT-BLU', 'SMP-COT-WHT'])
    const pieces = await api.catalog.listItems({ uom: 'piece' })
    expect(pieces.every((p) => p.uom === 'piece')).toBe(true)
    const white = all.find((i) => i.sku === 'SMP-COT-WHT')!
    expect(white.retailPrice).toBe(250)
    // Cashier sees retail-shop stock only: 100 + 60 − 12 (the godown's 120 − 20 is hidden by RLS).
    expect(white.stockQuantity).toBe(100 + 60 - 12)
    signInAs('owner')
    const ownerView = (await api.catalog.listItems()).find((i) => i.sku === 'SMP-COT-WHT')!
    expect(ownerView.stockQuantity).toBe(100 + 60 + 120 - 20 - 12)
    signInAs('cashier')
    expect(typeof white.stockQuantity).toBe('number')
  })

  it('creates and edits a product with variants through save_product', async () => {
    signInAs('owner')
    const [units, cats] = await Promise.all([api.catalog.listUnits(), api.catalog.listCategories()])
    const id = await api.catalog.saveProduct({
      code: 'API-TEST',
      name: 'API Test Product',
      description: null,
      categoryId: cats.find((c) => c.name === 'Other textile products')!.id,
      unitId: units.find((u) => u.kind === 'piece')!.id,
      hsnCodeId: null,
      taxRateId: null,
      isActive: true,
      brandId: null,
      variants: [{ sku: 'API-TEST-1', barcode: null, fabricCountId: null, colourId: null, widthId: null, designId: null, qualityId: null, sizeId: null, fabricId: null, dimensionId: null, lengthId: null, gsmId: null, isActive: true, retailPrice: 10, retailMinPrice: null, wholesalePrice: null, wholesaleMinPrice: null }],
    })
    const detail = await api.catalog.getProduct(id)
    expect(detail.variants[0]!.retailPrice).toBe(10)
    await api.catalog.saveProduct({ ...detail, name: 'API Test Product v2', variants: [{ ...detail.variants[0]!, retailPrice: 12 }] })
    const history = await api.catalog.priceHistory([detail.variants[0]!.id])
    expect(history.map((h) => h.price).sort()).toEqual([10, 12])
  })

  it('lists rolls, receives and cuts via an invoice', async () => {
    signInAs('warehouse_staff')
    const whs = await api.warehouses.list()
    const items = await api.catalog.listItems({ search: 'SMP-LIN' })
    const code = await api.inventory.receiveRoll({ variantId: items[0]!.variantId, warehouseId: whs.find((w) => w.code === 'MAIN')!.id, lengthMeters: 100 })
    const [roll] = await api.inventory.listRolls({ search: code })
    expect(roll).toMatchObject({ rollCode: code, originalLength: 100, remainingLength: 100, status: 'available' })

    signInAs('cashier')
    const draft = {
      channel: 'retail' as const,
      clientRequestId: 'api-test-bill-0001',
      customerId: null,
      customerName: null,
      placeOfSupplyStateCode: null,
      isCreditSale: false,
      billDiscount: 0,
      notes: null,
      lines: [{ variantId: roll!.variantId, warehouseId: roll!.warehouseId, rollId: roll!.id, quantity: 12, negotiatedPrice: null, discountPercent: 0, discountAmount: 0 }],
    }
    const invoiceId = await api.sales.createInvoice(draft)
    expect(await api.sales.createInvoice(draft)).toBe(invoiceId) // a retried bill is not billed twice
    signInAs('warehouse_staff')
    const [after] = await api.inventory.listRolls({ search: code })
    expect(after!.remainingLength).toBe(88)
    const moves = await api.inventory.movements({ rollId: roll!.id })
    expect(moves.map((m) => [m.type, m.delta])).toEqual([
      ['sale', -12],
      ['receipt', 100],
    ])

    signInAs('cashier')
    const inv = await api.sales.getInvoice(invoiceId)
    // Retail prices are GST-inclusive: 12 × 900 = 10800 paid; 5% sample rate extracted from it.
    expect(inv.lines[0]).toMatchObject({ quantity: 12, unitPrice: 900, taxableValue: 10285.71 })
    expect(inv.grandTotal).toBe(10800)
    expect(inv).toMatchObject({ pricesIncludeTax: true, invoiceKind: 'b2c' })
    expect(inv.invoiceNumber).toMatch(/^PRV\/\d{2}-\d{2}\/00003$/) // seed created 00001 and 00002
  })

  it('shows the seeded credit invoice and pending UPI payment to the accountant', async () => {
    signInAs('accountant')
    const open = await api.sales.listInvoices({ onlyOpenCredit: true })
    expect(open).toHaveLength(1)
    expect(open[0]!.customerName).toBe('Sample Traders (preview)') // invoices print the business name
    const pending = await api.payments.list({ status: 'pending_verification' })
    expect(pending).toHaveLength(1)
    expect(pending[0]!.amount).toBe(1000)
    await api.payments.verify(pending[0]!.id, 'bank_statement', '300000000002') // synthetic 12-digit UTR
    const [inv] = await api.sales.listInvoices({ onlyOpenCredit: true })
    expect(inv!.amountPaid).toBe(1000)
    const ledger = await api.credit.ledger(inv!.customerId!)
    expect(ledger.map((l) => l.type)).toEqual(['invoice', 'payment'])
    const interest = await api.credit.interest(inv!.id)
    expect(interest.interestAccrued).toBe(0) // not yet due (90 days)
    const allocations = await api.credit.allocations([inv!.id])
    expect(allocations[0]!.amount).toBe(1000)
  })

  it('denies the warehouse role access to sales and customers', async () => {
    signInAs('warehouse_staff')
    expect(await api.customers.list()).toEqual([]) // RLS hides rows
    await expect(
      api.sales.createInvoice({ channel: 'retail', clientRequestId: null, customerId: null, customerName: null, placeOfSupplyStateCode: null, isCreditSale: false, billDiscount: 0, notes: null, lines: [] }),
    ).rejects.toThrow(/sales.create/)
  })

  it('lists staff for the owner only', async () => {
    signInAs('owner')
    expect((await api.staff.list()).length).toBe(5)
    signInAs('cashier')
    await expect(api.staff.list()).rejects.toThrow(/users.view/)
  })
})
