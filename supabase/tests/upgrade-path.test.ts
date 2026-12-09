/**
 * Upgrade-path test: rebuilds the HOSTED database state as it was before the pending
 * migrations (0001–0009 applied, one organization bootstrapped, the owner's existing
 * product "Ramraj 2 in 1" at ₹450 retail / ₹400 wholesale with no GST rate or HSN),
 * then applies the pending migrations on top and checks nothing is lost or duplicated.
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
const APPLIED_ON_HOSTED = (file: string) => path.basename(file) < '20261210'

let db: PGlite
const before: { categories: { id: string; name: string }[]; productId: string; variantId: string; priceIds: string[] } = {
  categories: [], productId: '', variantId: '', priceIds: [],
}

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
  })
  before.categories = await rows(db, 'select id, name from public.product_categories order by name')
  before.variantId = (await one<{ id: string }>(db, 'select id from public.product_variants where product_id = $1', [before.productId])).id
  before.priceIds = (await rows<{ id: string }>(db, 'select id from public.product_prices where variant_id = $1 order by id', [before.variantId])).map((r) => r.id)

  await apply(files.filter((f) => !APPLIED_ON_HOSTED(f)))
})

afterAll(async () => {
  await db?.close()
})

describe('upgrade from the hosted state (0001–0009 + existing data)', () => {
  it('applies every pending migration without error', async () => {
    const pending = migrationFiles().filter((f) => !APPLIED_ON_HOSTED(f)).map((f) => path.basename(f))
    expect(pending).toEqual([
      '20261210000100_security_hardening.sql',
      '20261210000200_inventory_enums.sql',
      '20261210000300_locations_access_transfers.sql',
      '20261210000400_catalog_extensions.sql',
      '20261210000500_catalog_defaults.sql',
      '20261210000600_dual_pos_gst.sql',
      '20261210000700_wholesale_financial_isolation.sql',
    ])
  })

  it('keeps Ramraj 2 in 1 exactly as it was — same ids, ₹450 / ₹400, no duplicate, no GST rate invented', async () => {
    const products = await rows<{ id: string; tax_rate_id: string | null; hsn_code_id: string | null; brand_id: string | null }>(
      db, `select id, tax_rate_id, hsn_code_id, brand_id from public.products where code = '5045000' or name ilike 'ramraj 2 in 1'`)
    expect(products).toEqual([{ id: before.productId, tax_rate_id: null, hsn_code_id: null, brand_id: null }])
    const prices = await rows<{ id: string; tier: string; price: string }>(
      db, 'select id, tier::text, price from public.product_prices where variant_id = $1 and effective_to is null order by tier', [before.variantId])
    expect(prices.map((p) => [p.tier, p.price])).toEqual([['retail', '450.00'], ['wholesale', '400.00']])
    expect(prices.map((p) => p.id).sort()).toEqual([...before.priceIds].sort())
  })

  it('renames the default categories in place (same ids) and adds the new ones; nothing deleted', async () => {
    const after = await rows<{ id: string; name: string }>(db, 'select id, name from public.product_categories')
    const byId = new Map(after.map((c) => [c.id, c.name]))
    for (const c of before.categories) expect(byId.has(c.id)).toBe(true)
    expect(byId.get(before.categories.find((c) => c.name === 'Dhotis')!.id)).toBe('Dhotis')
    expect(byId.get(before.categories.find((c) => c.name === 'Linen')!.id)).toBe('Linen fabrics')
    expect(after.map((c) => c.name).sort()).toEqual(
      ['Bath towels', 'Bedsheets', 'Briefs', 'Cotton fabrics', 'Dhotis', 'Face towels', 'Hand towels', 'Handloom products',
       'Linen fabrics', 'Lungi', 'Other textile products', 'Silk products', 'Towels', 'Trousers', 'Vests'])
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
