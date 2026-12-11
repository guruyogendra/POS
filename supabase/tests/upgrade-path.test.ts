/**
 * Upgrade-path test: rebuilds the HOSTED database state (as checked read-only on
 * 2026-12-11: migrations 0001–0016 applied, one organization, the owner's products
 * "Ramraj 2 in 1" ₹450/₹400 and "ramraj kalyanam" ₹500/₹460, no GST rate or HSN, no
 * stock), then applies the pending migrations on top and checks nothing is lost or duplicated.
 *
 * Runs on PGlite (local PostgreSQL in WebAssembly) — NOT against hosted Supabase.
 * The owner id and timestamps are synthetic; the product mirrors the hosted record.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { as, createAuthUser, migrationFiles, one, rows } from './pglite-harness'

const OWNER = '00000000-0000-4000-8000-0000000000f1'
const CASHIER = '00000000-0000-4000-8000-0000000000f2'
const APPLIED_ON_HOSTED = (file: string) => path.basename(file) < '20261211'

let db: PGlite
const before: {
  categories: { id: string; name: string }[]; productId: string; variantId: string; priceIds: string[]; roundOff: boolean; managerPermissionCount: number
} = { categories: [], productId: '', variantId: '', priceIds: [], roundOff: false, managerPermissionCount: 0 }

async function apply(files: string[]) {
  for (const f of files) {
    try {
      await db.exec(readFileSync(f, 'utf8'))
    } catch (error) {
      throw new Error(`Migration failed: ${path.basename(f)}\n${(error as Error).message}`, { cause: error })
    }
  }
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm } })
  await db.exec(readFileSync(path.join(import.meta.dirname, 'supabase-shim.sql'), 'utf8'))
  const files = migrationFiles()
  await apply(files.filter(APPLIED_ON_HOSTED))

  // Hosted-like state: bootstrap + the owner's existing product.
  await createAuthUser(db, OWNER, 'owner@upgrade.test')
  await createAuthUser(db, CASHIER, 'cashier@upgrade.test')
  await as(db, 'authenticated', OWNER, async (tx) => {
    await tx.query(`select public.bootstrap_organization('Guru Prasad Textiles', 'Owner')`)
    await tx.query(`select public.add_staff_member('cashier@upgrade.test', 'Cashier', 'cashier')`)
    const cat = await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Dhotis'`)
    const unit = await one<{ id: string }>(tx, `select id from public.units where code = 'piece'`)
    before.productId = (await one<{ id: string }>(tx, `select public.save_product($1::jsonb) as id`, [JSON.stringify({
      code: '5045000', name: 'Ramraj 2 in 1', category_id: cat.id, unit_id: unit.id,
      variants: [{ sku: '5045000', retail_price: 450, wholesale_price: 400 }],
    })])).id
    const ramraj = await one<{ id: string }>(tx, `select id from public.brands where name = 'Ramraj'`)
    await tx.query(`select public.save_product($1::jsonb)`, [JSON.stringify({
      code: '5047000', name: 'ramraj kalyanam', category_id: cat.id, unit_id: unit.id, brand_id: ramraj.id,
      variants: [{ sku: '5047000', retail_price: 500, wholesale_price: 460 }],
    })])
  })
  before.categories = await rows(db, 'select id, name from public.product_categories order by name')
  before.variantId = (await one<{ id: string }>(db, 'select id from public.product_variants where product_id = $1', [before.productId])).id
  before.priceIds = (await rows<{ id: string }>(db, 'select id from public.product_prices where variant_id = $1 order by id', [before.variantId])).map((r) => r.id)

  before.roundOff = (await one<{ r: boolean }>(db, 'select round_off_invoice_total as r from public.business_settings')).r
  before.managerPermissionCount = (await one<{ n: number }>(db, `select count(*)::int as n from public.role_permissions where role = 'manager'`)).n
  await apply(files.filter((f) => !APPLIED_ON_HOSTED(f)))
})

afterAll(async () => {
  await db?.close()
})

describe('upgrade from the hosted state (0001–0016 + existing data)', () => {
  it('applies every pending migration without error', async () => {
    const pending = migrationFiles().filter((f) => !APPLIED_ON_HOSTED(f)).map((f) => path.basename(f))
    expect(pending).toEqual(['20261211000100_upi_cash_payments.sql', '20261211000200_exact_paise_upi_verifiers.sql'])
  })

  it('keeps Ramraj 2 in 1 exactly as it was — same ids, ₹450 / ₹400, no duplicate, no GST rate invented', async () => {
    const products = await rows<{ id: string; tax_rate_id: string | null; hsn_code_id: string | null; brand_id: string | null }>(
      db, `select id, tax_rate_id, hsn_code_id, brand_id from public.products where code = '5045000' or name ilike 'ramraj 2 in 1'`)
    expect(products).toEqual([{ id: before.productId, tax_rate_id: null, hsn_code_id: null, brand_id: null }])
    const second = await rows<{ p: string }>(db, `select pp.tier::text || '=' || pp.price as p from public.products pr join public.product_variants v on v.product_id = pr.id
      join public.product_prices pp on pp.variant_id = v.id and pp.effective_to is null where pr.code = '5047000' order by 1`)
    expect(second.map((r) => r.p)).toEqual(['retail=500.00', 'wholesale=460.00'])
    const prices = await rows<{ id: string; tier: string; price: string }>(
      db, 'select id, tier::text, price from public.product_prices where variant_id = $1 and effective_to is null order by tier', [before.variantId])
    expect(prices.map((p) => [p.tier, p.price])).toEqual([['retail', '450.00'], ['wholesale', '400.00']])
    expect(prices.map((p) => p.id).sort()).toEqual([...before.priceIds].sort())
  })

  it('keeps every category with the same id and name; nothing deleted or renamed', async () => {
    const after = await rows<{ id: string; name: string }>(db, 'select id, name from public.product_categories order by name')
    expect(after).toEqual(before.categories)
    expect(after.map((c) => c.name)).toEqual(
      ['Bath towels', 'Bedsheets', 'Briefs', 'Cotton fabrics', 'Dhotis', 'Face towels', 'Hand towels', 'Handloom products',
       'Linen fabrics', 'Lungi', 'Other textile products', 'Silk products', 'Towels', 'Trousers', 'Vests'])
  })

  it('switches the existing business to exact paise (round-off was ON on hosted)', async () => {
    expect(before.roundOff).toBe(true)
    expect(await one(db, 'select round_off_invoice_total from public.business_settings')).toEqual({ round_off_invoice_total: false })
  })

  it('limits UPI verification to owner and accountant without removing other manager permissions', async () => {
    const perms = async (role: string) => (await rows<{ p: string }>(db, 'select permission_code as p from public.role_permissions where role = $1', [role])).map((r) => r.p)
    expect(await perms('owner')).toContain('payments.verify_upi')
    expect(await perms('accountant')).toContain('payments.verify_upi')
    const manager = await perms('manager')
    expect(manager).not.toContain('payments.verify_upi')
    expect(manager.length).toBe(before.managerPermissionCount) // nothing removed from the manager
    expect(manager).toContain('payments.verify')
  })

  it('adds UPI settings disabled and empty (no UPI ID is invented)', async () => {
    expect(await one(db, 'select upi_enabled, upi_vpa, upi_payee_name from public.business_settings')).toEqual({ upi_enabled: false, upi_vpa: null, upi_payee_name: null })
  })

  it('creates no stock, locations, GST rates, HSN codes or GSTINs', async () => {
    const counts = await one<Record<string, number>>(db, `select
      (select count(*)::int from public.piece_stock) as piece_stock, (select count(*)::int from public.rolls) as rolls,
      (select count(*)::int from public.stock_movements) as movements, (select count(*)::int from public.warehouses) as locations,
      (select count(*)::int from public.tax_rates) as tax_rates, (select count(*)::int from public.tax_rate_versions) as tax_versions,
      (select count(*)::int from public.hsn_codes) as hsn, (select count(*)::int from public.business_settings where gstin is not null) as gstin`)
    expect(counts).toEqual({ piece_stock: 0, rolls: 0, movements: 0, locations: 0, tax_rates: 0, tax_versions: 0, hsn: 0, gstin: 0 })
  })

  it('sets the agreed defaults: retail GST-inclusive, wholesale GST-exclusive', async () => {
    const s = await one(db, 'select retail_prices_include_tax, wholesale_prices_include_tax from public.business_settings')
    expect(s).toEqual({ retail_prices_include_tax: true, wholesale_prices_include_tax: false })
  })

  it('removes wholesale and credit visibility from the existing cashier role', async () => {
    const perms = (await rows<{ p: string }>(db, `select permission_code as p from public.role_permissions where role = 'cashier'`)).map((r) => r.p)
    expect(perms).not.toContain('sales.wholesale')
    expect(perms).not.toContain('credit.view')
    expect(perms).not.toContain('finance.view_wholesale')
    expect(perms).toContain('inventory.retail_locations')
    const owner = (await rows<{ p: string }>(db, `select permission_code as p from public.role_permissions where role = 'owner'`)).map((r) => r.p)
    expect(owner).toEqual(expect.arrayContaining(['finance.view_wholesale', 'credit.view', 'settings.manage']))
  })

  it('keeps RLS on every table and the owner fully working after the upgrade', async () => {
    const noRls = await rows(db, `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                                   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)
    expect(noRls).toEqual([])
    const seen = await as(db, 'authenticated', OWNER, (tx) => rows(tx, `select id from public.products where code = '5045000'`))
    expect(seen).toEqual([{ id: before.productId }])
    await as(db, 'authenticated', OWNER, (tx) => tx.query(`update public.business_settings set state_code = '33'`))
    await expect(as(db, 'anon', null, (tx) => tx.query('select * from public.products'))).rejects.toThrow(/permission denied/)
  })
})
