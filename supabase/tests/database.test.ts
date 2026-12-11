/**
 * Integration tests of the SQL migrations on PGlite (PostgreSQL in WebAssembly)
 * with a Supabase auth shim. NOT a test against hosted Supabase.
 *
 * All names, codes, prices and tax rates below are SYNTHETIC TEST DATA.
 */
import type { PGlite, Transaction } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { computeOverdueInterest } from '../../src/domain/credit'
import { addDays } from '../../src/domain/dates'
import { gstinCheckChar } from '../../src/domain/gst'
import { computeInvoice } from '../../src/domain/invoice'
import { percentToBp, rupeesToPaise } from '../../src/domain/money'
import { ROLE_PERMISSIONS } from '../../src/domain/permissions'
import { toMilli } from '../../src/domain/quantity'
import { as, createAuthUser, createTestDatabase, one, rows } from './pglite-harness'

const U = {
  owner: '00000000-0000-4000-8000-000000000001',
  cashier: '00000000-0000-4000-8000-000000000002',
  warehouse: '00000000-0000-4000-8000-000000000003',
  accountant: '00000000-0000-4000-8000-000000000004',
  outsider: '00000000-0000-4000-8000-000000000005',
}

let db: PGlite
const ids: Record<string, string> = {}

const asUser = <T>(user: string, fn: (tx: Transaction) => Promise<T>) => as(db, 'authenticated', user, fn)

async function expectError(promise: Promise<unknown>, pattern: RegExp) {
  await expect(promise).rejects.toThrow(pattern)
}

beforeAll(async () => {
  db = await createTestDatabase()
  for (const [name, id] of Object.entries(U)) await createAuthUser(db, id, `${name}@example.test`)
})

afterAll(async () => {
  await db?.close()
})

describe('schema', () => {
  it('enables RLS on every public table', async () => {
    const noRls = await rows<{ relname: string }>(
      db,
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    )
    expect(noRls).toEqual([])
  })

  it('stores the same role → permission matrix as the frontend', async () => {
    const dbRows = await rows<{ role: keyof typeof ROLE_PERMISSIONS; permission_code: string }>(
      db,
      'select role::text, permission_code from public.role_permissions',
    )
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      const fromDb = dbRows.filter((r) => r.role === role).map((r) => r.permission_code).sort()
      expect(fromDb, role).toEqual([...ROLE_PERMISSIONS[role]].sort())
    }
  })

  it('does not let anon read anything', async () => {
    // Since migration 0010 anon has no table privileges at all (before: RLS returned no rows).
    await expectError(as(db, 'anon', null, (tx) => rows(tx, 'select * from public.organizations')), /permission denied/)
    await expectError(as(db, 'anon', null, (tx) => tx.query('select public.my_permissions()')), /permission denied/)
  })
})

describe('bootstrap and staff', () => {
  it('lets the first user bootstrap the organization with defaults', async () => {
    const r = await asUser(U.owner, (tx) =>
      one<{ id: string }>(tx, `select public.bootstrap_organization('Test Org', 'Test Owner') as id`),
    )
    ids.org = r.id
    const settings = await asUser(U.owner, (tx) =>
      one<{ default_credit_days: number; overdue_interest_rate: string; gstin: string | null }>(
        tx,
        'select default_credit_days, overdue_interest_rate, gstin from public.business_settings',
      ),
    )
    expect(settings).toEqual({ default_credit_days: 90, overdue_interest_rate: '18.00', gstin: null })
    const cats = await asUser(U.owner, (tx) => rows<{ name: string }>(tx, 'select name from public.product_categories order by sort_order'))
    expect(cats.map((c) => c.name)).toEqual([
      'Bedsheets', 'Lungi', 'Dhotis', 'Towels', 'Bath towels', 'Hand towels', 'Face towels', 'Trousers', 'Vests', 'Briefs',
      'Cotton fabrics', 'Linen fabrics', 'Silk products', 'Handloom products', 'Other textile products',
    ])
    const taxRates = await asUser(U.owner, (tx) => rows(tx, 'select * from public.tax_rates'))
    expect(taxRates).toEqual([]) // no GST rates are invented
  })

  it('refuses a second bootstrap', async () => {
    await expectError(
      asUser(U.outsider, (tx) => tx.query(`select public.bootstrap_organization('Other', 'Someone')`)),
      /already been set up/,
    )
  })

  it('lets the owner add staff with roles', async () => {
    await asUser(U.owner, async (tx) => {
      await tx.query(`select public.add_staff_member('cashier@example.test', 'Test Cashier', 'cashier')`)
      await tx.query(`select public.add_staff_member('warehouse@example.test', 'Test Storekeeper', 'warehouse_staff')`)
      await tx.query(`select public.add_staff_member('accountant@example.test', 'Test Accountant', 'accountant')`)
    })
    const perms = await asUser(U.cashier, (tx) => rows<{ p: string }>(tx, 'select public.my_permissions() as p'))
    expect(perms.map((p) => p.p).sort()).toEqual([...ROLE_PERMISSIONS.cashier].sort())
  })

  it('prevents non-owners from managing staff or escalating their own role', async () => {
    await expectError(
      asUser(U.cashier, (tx) => tx.query(`select public.update_staff_member($1, 'owner', true)`, [U.cashier])),
      /Permission denied: users.manage/,
    )
    await expectError(
      asUser(U.cashier, (tx) => tx.query(`update public.profiles set role = 'owner' where id = $1`, [U.cashier])),
      /permission denied/,
    )
    // Own name is editable
    await asUser(U.cashier, (tx) => tx.query(`update public.profiles set full_name = 'Renamed Cashier' where id = $1`, [U.cashier]))
  })

  it('protects the last active owner', async () => {
    await expectError(
      asUser(U.owner, (tx) => tx.query(`select public.update_staff_member($1, 'manager', true)`, [U.owner])),
      /last active owner/,
    )
  })

  it('isolates users without a profile', async () => {
    const r = await asUser(U.outsider, (tx) => rows(tx, 'select * from public.business_settings'))
    expect(r).toEqual([])
  })
})

describe('settings and catalogue', () => {
  it('lets the owner configure settings, but not a cashier', async () => {
    await asUser(U.owner, (tx) =>
      tx.query(`update public.business_settings set state_code = '29', remnant_threshold_meters = 2, invoice_prefix = 'T'`),
    )
    const r = await asUser(U.cashier, (tx) => tx.query(`update public.business_settings set default_credit_days = 5`))
    expect(r.affectedRows).toBe(0)
    const s = await asUser(U.owner, (tx) => one<{ default_credit_days: number }>(tx, 'select default_credit_days from public.business_settings'))
    expect(s.default_credit_days).toBe(90)
  })

  it('validates GSTIN format in the database', async () => {
    await expectError(asUser(U.owner, (tx) => tx.query(`update public.business_settings set gstin = 'NOT-A-GSTIN'`)), /check constraint/)
    const body = '29ABCDE1234F1Z'
    await asUser(U.owner, (tx) => tx.query(`update public.business_settings set gstin = $1`, [body + gstinCheckChar(body)]))
  })

  it('builds a catalogue with configurable tax, counts and attributes', async () => {
    await asUser(U.owner, async (tx) => {
      ids.tax = (await one<{ id: string }>(tx, `insert into public.tax_rates (organization_id, name, rate) values ($1, 'TEST RATE A', 5) returning id`, [ids.org])).id
      ids.hsn = (await one<{ id: string }>(tx, `insert into public.hsn_codes (organization_id, code, default_tax_rate_id) values ($1, '1234', $2) returning id`, [ids.org, ids.tax])).id
      const cat = await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Cotton fabrics'`)
      const meter = await one<{ id: string }>(tx, `select id from public.units where code = 'meter'`)
      const piece = await one<{ id: string }>(tx, `select id from public.units where code = 'piece'`)
      ids.count = (await one<{ id: string }>(tx, `insert into public.fabric_counts (organization_id, label) values ($1, 'TEST-COUNT') returning id`, [ids.org])).id
      ids.colour = (await one<{ id: string }>(tx, `insert into public.attribute_values (organization_id, attribute, value) values ($1, 'colour', 'Test Colour') returning id`, [ids.org])).id
      ids.width = (await one<{ id: string }>(tx, `insert into public.attribute_values (organization_id, attribute, value) values ($1, 'width', 'Test Width') returning id`, [ids.org])).id

      const p1 = await one<{ id: string }>(tx,
        `insert into public.products (organization_id, category_id, code, name, unit_id, hsn_code_id, tax_rate_id)
         values ($1, $2, 'TFAB', 'Test Fabric', $3, $4, $5) returning id`, [ids.org, cat.id, meter.id, ids.hsn, ids.tax])
      ids.fabric = (await one<{ id: string }>(tx,
        `insert into public.product_variants (organization_id, product_id, sku, fabric_count_id, colour_id, width_id)
         values ($1, $2, 'TFAB-1', $3, $4, $5) returning id`, [ids.org, p1.id, ids.count, ids.colour, ids.width])).id

      const p2 = await one<{ id: string }>(tx,
        `insert into public.products (organization_id, category_id, code, name, unit_id, hsn_code_id, tax_rate_id)
         values ($1, $2, 'TPCS', 'Test Piece Item', $3, $4, $5) returning id`, [ids.org, cat.id, piece.id, ids.hsn, ids.tax])
      ids.pieceItem = (await one<{ id: string }>(tx,
        `insert into public.product_variants (organization_id, product_id, sku) values ($1, $2, 'TPCS-1') returning id`, [ids.org, p2.id])).id

      await tx.query(`select public.set_variant_price($1, 'retail', 250, 200)`, [ids.fabric])
      await tx.query(`select public.set_variant_price($1, 'wholesale', 210, 190)`, [ids.fabric])
      await tx.query(`select public.set_variant_price($1, 'retail', 1200)`, [ids.pieceItem])
      await tx.query(`select public.set_variant_price($1, 'retail', 260, 200)`, [ids.fabric]) // price change keeps history

      // WH1 = retail shop, WH2 = wholesale warehouse.
      ids.wh1 = (await one<{ id: string }>(tx, `insert into public.warehouses (organization_id, code, name, location_type) values ($1, 'WH1', 'Test Retail Shop', 'retail') returning id`, [ids.org])).id
      ids.wh2 = (await one<{ id: string }>(tx, `insert into public.warehouses (organization_id, code, name) values ($1, 'WH2', 'Test Warehouse 2') returning id`, [ids.org])).id
      await tx.query('select public.set_staff_locations($1, $2::uuid[])', [U.warehouse, `{${ids.wh1},${ids.wh2}}`])
    })
    const history = await asUser(U.owner, (tx) =>
      rows<{ price: string; current: boolean }>(tx,
        `select price, effective_to is null as current from public.product_prices where variant_id = $1 and tier = 'retail' order by created_at, price`, [ids.fabric]))
    expect(history).toEqual([{ price: '250.00', current: false }, { price: '260.00', current: true }])
    await asUser(U.owner, (tx) => tx.query(`select public.set_variant_price($1, 'retail', 250, 200)`, [ids.fabric]))

    const cat = await asUser(U.cashier, (tx) =>
      one<{ retail_price: string; wholesale_price: string; colour: string; uom_kind: string; gst_rate: string }>(
        tx, `select retail_price, wholesale_price, colour, uom_kind, gst_rate from public.variant_catalog where variant_id = $1`, [ids.fabric]))
    expect(cat).toEqual({ retail_price: '250.00', wholesale_price: '210.00', colour: 'Test Colour', uom_kind: 'meter', gst_rate: '5.00' })
  })

  it('rejects attribute values of the wrong type on a variant', async () => {
    await expectError(
      asUser(U.owner, (tx) =>
        tx.query(`update public.product_variants set colour_id = $1 where id = $2`, [ids.width, ids.fabric])),
      /is not a colour/,
    )
  })

  it('blocks catalogue writes and price changes for cashiers', async () => {
    await expectError(asUser(U.cashier, (tx) => tx.query(`select public.set_variant_price($1, 'retail', 1)`, [ids.fabric])), /pricing.manage/)
    await expectError(
      asUser(U.cashier, (tx) => tx.query(`insert into public.fabric_counts (organization_id, label) values ($1, 'X')`, [ids.org])),
      /row-level security/,
    )
  })
})

describe('inventory', () => {
  it('receives a 100 m roll and piece stock (warehouse staff)', async () => {
    const roll = await asUser(U.warehouse, (tx) =>
      one<{ id: string; roll_code: string; remaining_length: string; status: string }>(
        tx, `select id, roll_code, remaining_length, status from public.receive_roll($1, $2, 100)`, [ids.fabric, ids.wh1]))
    ids.roll = roll.id
    expect(roll.remaining_length).toBe('100.000')
    expect(roll.status).toBe('available')
    expect(roll.roll_code).toMatch(/^R\d{4}-000001$/)
    const qty = await asUser(U.warehouse, (tx) => one<{ q: number }>(tx, `select public.receive_pieces($1, $2, 10) as q`, [ids.pieceItem, ids.wh1]))
    expect(qty.q).toBe(10)
  })

  it('rejects rolls for piece items and non-positive lengths', async () => {
    await expectError(asUser(U.warehouse, (tx) => tx.query(`select public.receive_roll($1, $2, 10)`, [ids.pieceItem, ids.wh1])), /meter-based/)
    await expectError(asUser(U.warehouse, (tx) => tx.query(`select public.receive_roll($1, $2, 0)`, [ids.fabric, ids.wh1])), /greater than zero/)
  })

  it('does not allow direct stock table writes, even for warehouse staff', async () => {
    await expectError(asUser(U.warehouse, (tx) => tx.query(`update public.rolls set remaining_length = 500`)), /permission denied/)
    await expectError(
      asUser(U.warehouse, (tx) => tx.query(`update public.piece_stock set quantity = 999`)),
      /permission denied/,
    )
  })

  it('makes negative stock impossible at the constraint level', async () => {
    await expectError(db.query(`update public.rolls set remaining_length = -1 where id = $1`, [ids.roll]), /rolls_remaining_non_negative|check constraint/)
    await expectError(db.query(`update public.piece_stock set quantity = -1`), /piece_stock_non_negative/)
  })

  it('keeps the stock movement journal append-only', async () => {
    await expectError(db.query(`update public.stock_movements set quantity_delta = 1`), /append-only/)
    await expectError(db.query(`delete from public.stock_movements`), /append-only/)
  })

  it('denies inventory receipts to cashiers', async () => {
    await expectError(asUser(U.cashier, (tx) => tx.query(`select public.receive_pieces($1, $2, 1)`, [ids.pieceItem, ids.wh1])), /inventory.receive/)
  })
})

describe('sales, payments and credit', () => {
  it('bills 12 m from a 100 m roll + 3 pieces and leaves 88 m / 7 pcs', async () => {
    const invoiceId = await asUser(U.cashier, (tx) =>
      one<{ id: string }>(tx, `select public.create_sales_invoice($1::jsonb) as id`, [
        JSON.stringify({
          channel: 'retail',
          lines: [
            { variant_id: ids.fabric, warehouse_id: ids.wh1, roll_id: ids.roll, quantity: 12.5, discount_percent: 10 },
            { variant_id: ids.pieceItem, warehouse_id: ids.wh1, quantity: 3 },
          ],
          bill_discount: 100,
        }),
      ]),
    )
    ids.invoice1 = invoiceId.id
    const roll = await asUser(U.warehouse, (tx) => one<{ remaining_length: string }>(tx, 'select remaining_length from public.rolls where id = $1', [ids.roll]))
    expect(roll.remaining_length).toBe('87.500')
    const pcs = await asUser(U.warehouse, (tx) => one<{ quantity: number }>(tx, 'select quantity from public.piece_stock where variant_id = $1', [ids.pieceItem]))
    expect(pcs.quantity).toBe(7)
  })

  it('computes exactly the same invoice totals as the TypeScript domain logic', async () => {
    const inv = await asUser(U.cashier, (tx) =>
      one<Record<string, string>>(tx,
        `select invoice_number, gross_amount, discount_amount, taxable_amount, cgst_amount, sgst_amount, igst_amount, round_off, grand_total, supply_type
           from public.sales_invoices where id = $1`, [ids.invoice1]))
    const ts = computeInvoice({
      lines: [
        { key: '1', description: '', hsnCode: '1234', uom: 'meter', quantityMilli: toMilli('12.5'), unitPricePaise: rupeesToPaise(250), listPricePaise: rupeesToPaise(250), priceSource: 'retail', discountPercentBp: percentToBp(10), gstRateBp: percentToBp(5) },
        { key: '2', description: '', hsnCode: '1234', uom: 'piece', quantityMilli: toMilli(3), unitPricePaise: rupeesToPaise(1200), listPricePaise: rupeesToPaise(1200), priceSource: 'retail', gstRateBp: percentToBp(5) },
      ],
      supplyType: 'intra_state',
      pricesIncludeTax: true, // retail prices are GST-inclusive by default (migration 0015)
      billDiscountPaise: rupeesToPaise(100),
      roundOffToRupee: false, // exact paise: round-off is off by default (migration 0018)
    })
    const paise = (v: string) => rupeesToPaise(v)
    expect(inv.invoice_number).toMatch(/^T\/\d{2}-\d{2}\/00001$/) // short FY label keeps numbers ≤ 16 chars
    expect(inv.supply_type).toBe('intra_state')
    expect({
      gross: paise(inv.gross_amount!), discount: paise(inv.discount_amount!), taxable: paise(inv.taxable_amount!),
      cgst: paise(inv.cgst_amount!), sgst: paise(inv.sgst_amount!), igst: paise(inv.igst_amount!),
      roundOff: paise(inv.round_off!), grand: paise(inv.grand_total!),
    }).toEqual({
      gross: ts.totals.grossPaise, discount: ts.totals.discountPaise, taxable: ts.totals.taxablePaise,
      cgst: ts.totals.cgstPaise, sgst: ts.totals.sgstPaise, igst: ts.totals.igstPaise,
      roundOff: ts.totals.roundOffPaise, grand: ts.totals.grandTotalPaise,
    })
  })

  it('refuses to oversell a roll and rolls back the whole invoice', async () => {
    await expectError(
      asUser(U.cashier, (tx) =>
        tx.query(`select public.create_sales_invoice($1::jsonb)`, [
          JSON.stringify({
            channel: 'retail',
            lines: [
              { variant_id: ids.pieceItem, warehouse_id: ids.wh1, quantity: 1 },
              { variant_id: ids.fabric, warehouse_id: ids.wh1, roll_id: ids.roll, quantity: 87.501 },
            ],
          }),
        ])),
      /has only 87.500 m remaining/,
    )
    const pcs = await asUser(U.warehouse, (tx) => one<{ quantity: number }>(tx, 'select quantity from public.piece_stock where variant_id = $1', [ids.pieceItem]))
    expect(pcs.quantity).toBe(7) // the piece line was rolled back too
  })

  it('enforces negotiated-price permissions and minimum prices', async () => {
    const sale = (price: number) =>
      JSON.stringify({ channel: 'retail', lines: [{ variant_id: ids.fabric, warehouse_id: ids.wh1, roll_id: ids.roll, quantity: 1, negotiated_price: price }] })
    await expectError(asUser(U.cashier, (tx) => tx.query(`select public.create_sales_invoice($1::jsonb)`, [sale(150)])), /below the minimum/)
    await asUser(U.cashier, (tx) => tx.query(`select public.create_sales_invoice($1::jsonb)`, [sale(220)]))
    await asUser(U.owner, (tx) => tx.query(`select public.create_sales_invoice($1::jsonb)`, [sale(150)])) // owner may approve
    await expectError(
      asUser(U.warehouse, (tx) => tx.query(`select public.create_sales_invoice($1::jsonb)`, [sale(220)])),
      /sales.create/,
    )
  })

  it('enforces role discount limits', async () => {
    await asUser(U.owner, (tx) => tx.query(`insert into public.role_discount_limits (organization_id, role, max_discount_percent) values ($1, 'cashier', 5)`, [ids.org]))
    await expectError(
      asUser(U.cashier, (tx) => tx.query(`select public.create_sales_invoice($1::jsonb)`, [
        JSON.stringify({ channel: 'retail', lines: [{ variant_id: ids.pieceItem, warehouse_id: ids.wh1, quantity: 1, discount_percent: 6 }] }),
      ])),
      /limit for your role/,
    )
  })

  it('runs a credit sale: 90-day due date, pending UPI not credited until verified', async () => {
    await expectError(
      asUser(U.cashier, (tx) => tx.query(`insert into public.customers (organization_id, name, credit_allowed) values ($1, 'X', true)`, [ids.org])),
      /credit.manage/,
    )
    // Creating a credit customer needs customers.manage AND credit.manage (owner/manager).
    ids.customer = (
      await asUser(U.owner, (tx) =>
        one<{ id: string }>(tx, `insert into public.customers (organization_id, name, customer_type, state_code, credit_allowed, credit_limit)
                                 values ($1, 'Test Wholesale Buyer', 'wholesale', '29', true, 100000) returning id`, [ids.org]))
    ).id

    // Cashiers bill retail only; the owner may explicitly sell wholesale from retail-shop stock.
    const inv = await asUser(U.owner, (tx) =>
      one<{ id: string }>(tx, `select public.create_sales_invoice($1::jsonb) as id`, [
        JSON.stringify({ channel: 'wholesale', customer_id: ids.customer, is_credit_sale: true,
          lines: [{ variant_id: ids.fabric, warehouse_id: ids.wh1, roll_id: ids.roll, quantity: 10 }] }),
      ]))
    ids.creditInvoice = inv.id
    const header = await asUser(U.accountant, (tx) =>
      one<{ invoice_date: string; due_date: string; grand_total: string; interest_rate: string }>(tx,
        `select invoice_date::text, due_date::text, grand_total, interest_rate from public.sales_invoices where id = $1`, [inv.id]))
    expect(header.due_date).toBe(addDays(header.invoice_date, 90))
    expect(header.interest_rate).toBe('18.00')
    expect(header.grand_total).toBe('2205.00') // 10 m × 210 = 2100 + 5% test rate

    // Wholesale payments are recorded by finance staff (cashiers cannot see wholesale invoices — migration 0016).
    const payId = await asUser(U.accountant, (tx) =>
      one<{ id: string }>(tx, `select public.record_payment('upi', 1000, $1, $2, 'TEST-REF') as id`, [ids.customer, inv.id]))
    const pending = await asUser(U.accountant, (tx) =>
      one<{ status: string; balance: string }>(tx,
        `select p.status, b.balance from public.payments p, public.customer_balances b where p.id = $1 and b.customer_id = $2`, [payId.id, ids.customer]))
    expect(pending).toEqual({ status: 'pending_verification', balance: '2205.00' })

    await expectError(
      asUser(U.cashier, (tx) => tx.query(`select public.verify_payment($1, 'bank_statement', '300000000001')`, [payId.id])),
      /payments.verify/,
    )
    await expectError(
      asUser(U.accountant, (tx) => tx.query(`select public.confirm_gateway_payment($1, 'x', 1000, '{}'::jsonb)`, [payId.id])),
      /permission denied/,
    )
    await asUser(U.accountant, (tx) => tx.query(`select public.verify_payment($1, 'bank_statement', '300000000001')`, [payId.id]))
    const after = await asUser(U.accountant, (tx) =>
      one<{ outstanding: string; balance: string }>(tx,
        `select ib.outstanding, cb.balance from public.invoice_balances ib, public.customer_balances cb
          where ib.invoice_id = $1 and cb.customer_id = $2`, [inv.id, ids.customer]))
    expect(after).toEqual({ outstanding: '1205.00', balance: '1205.00' })
  })

  it('confirms gateway payments only via the service role, idempotently and amount-checked', async () => {
    const payId = await asUser(U.accountant, (tx) =>
      one<{ id: string }>(tx, `select public.record_payment('upi', 5, $1, $2) as id`, [ids.customer, ids.creditInvoice]))
    await expectError(
      as(db, 'service_role', null, (tx) => tx.query(`select public.confirm_gateway_payment($1, 'GW-1', 6, '{}'::jsonb)`, [payId.id])),
      /does not match/,
    )
    await as(db, 'service_role', null, (tx) => tx.query(`select public.confirm_gateway_payment($1, 'GW-1', 5, '{}'::jsonb)`, [payId.id]))
    await as(db, 'service_role', null, (tx) => tx.query(`select public.confirm_gateway_payment($1, 'GW-1', 5, '{}'::jsonb)`, [payId.id]))
    const p = await asUser(U.accountant, (tx) => one<{ status: string; evidence: string }>(tx, 'select status, evidence from public.payments where id = $1', [payId.id]))
    expect(p).toEqual({ status: 'confirmed', evidence: 'gateway_webhook' })
  })

  it('confirms cash immediately (attested by the recorder) and allocates it', async () => {
    const payId = await asUser(U.owner, (tx) =>
      one<{ id: string }>(tx, `select public.record_payment('cash', 200, $1) as id`, [ids.customer]))
    const alloc = await asUser(U.accountant, (tx) =>
      rows<{ amount: string }>(tx, 'select amount from public.payment_allocations where payment_id = $1', [payId.id]))
    expect(alloc).toEqual([{ amount: '200.00' }])
  })

  it('computes overdue interest identically to the TypeScript domain logic', async () => {
    const inv = await asUser(U.accountant, (tx) =>
      one<{ due_date: string; grand_total: string }>(tx, 'select due_date::text, grand_total from public.sales_invoices where id = $1', [ids.creditInvoice]))
    const payments = await asUser(U.accountant, (tx) =>
      rows<{ d: string; amount: string }>(tx,
        `select p.payment_date::text as d, a.amount from public.payment_allocations a join public.payments p on p.id = a.payment_id
          where a.invoice_id = $1`, [ids.creditInvoice]))
    const asOf = addDays(inv.due_date, 45)
    const dbInterest = await asUser(U.accountant, (tx) =>
      one<{ interest_accrued: string; days_overdue: number }>(tx, `select * from public.calculate_invoice_interest($1, $2::date)`, [ids.creditInvoice, asOf]))
    const ts = computeOverdueInterest({
      amountPaise: rupeesToPaise(inv.grand_total),
      dueDate: inv.due_date,
      payments: payments.map((p) => ({ date: p.d, amountPaise: rupeesToPaise(p.amount) })),
      asOf,
      policy: { annualInterestBp: 1800, graceDays: 0 },
    })
    expect(rupeesToPaise(dbInterest.interest_accrued)).toBe(ts.interestPaise)
    expect(ts.interestPaise).toBeGreaterThan(0)
    expect(dbInterest.days_overdue).toBe(45)
  })

  it('keeps the customer ledger append-only', async () => {
    await expectError(db.query(`update public.customer_ledger_entries set debit = 0`), /append-only/)
  })

  it('enforces credit limits', async () => {
    await expectError(
      asUser(U.owner, (tx) => tx.query(`select public.create_sales_invoice($1::jsonb)`, [
        JSON.stringify({ channel: 'wholesale', customer_id: ids.customer, is_credit_sale: true,
          lines: [{ variant_id: ids.fabric, warehouse_id: ids.wh1, roll_id: ids.roll, quantity: 70, negotiated_price: 2000 }] }),
      ])),
      /Credit limit exceeded/,
    )
  })

  it('cancels an invoice, restoring stock', async () => {
    const before = await asUser(U.warehouse, (tx) => one<{ quantity: number }>(tx, 'select quantity from public.piece_stock where variant_id = $1', [ids.pieceItem]))
    const invId = await asUser(U.cashier, (tx) =>
      one<{ id: string }>(tx, `select public.create_sales_invoice($1::jsonb) as id`, [
        JSON.stringify({ channel: 'retail', lines: [{ variant_id: ids.pieceItem, warehouse_id: ids.wh1, quantity: 2 }] }),
      ]))
    await expectError(asUser(U.cashier, (tx) => tx.query(`select public.cancel_sales_invoice($1, 'test')`, [invId.id])), /sales.cancel/)
    await asUser(U.owner, (tx) => tx.query(`select public.cancel_sales_invoice($1, 'Test cancellation')`, [invId.id]))
    const after = await asUser(U.warehouse, (tx) => one<{ quantity: number }>(tx, 'select quantity from public.piece_stock where variant_id = $1', [ids.pieceItem]))
    expect(after.quantity).toBe(before.quantity)
  })
})

describe('transfers and adjustments', () => {
  it('transfers a roll and pieces between warehouses (direct transfer: approvers only)', async () => {
    await expectError(
      asUser(U.warehouse, (tx) =>
        tx.query(`select public.transfer_stock($1, $2, array[$3]::uuid[], '[]'::jsonb, 'test')`, [ids.wh1, ids.wh2, ids.roll])),
      /Direct transfers need transfer approval rights/,
    )
    await asUser(U.owner, (tx) =>
      tx.query(`select public.transfer_stock($1, $2, array[$3]::uuid[], $4::jsonb, 'test')`, [
        ids.wh1, ids.wh2, ids.roll, JSON.stringify([{ variant_id: ids.pieceItem, quantity: 2 }]),
      ]))
    const levels = await asUser(U.warehouse, (tx) =>
      rows<{ warehouse_id: string; uom_kind: string; quantity: string }>(tx,
        'select warehouse_id, uom_kind, quantity::text from public.stock_levels order by uom_kind, warehouse_id'))
    const wh2 = levels.filter((l) => l.warehouse_id === ids.wh2)
    expect(wh2.map((l) => l.uom_kind).sort()).toEqual(['meter', 'piece'])
  })

  it('records damage and stock counts with mandatory reasons', async () => {
    await expectError(asUser(U.warehouse, (tx) => tx.query(`select public.record_roll_damage($1, 1, '')`, [ids.roll])), /reason/)
    const r = await asUser(U.warehouse, (tx) =>
      one<{ remaining_length: string }>(tx, `select remaining_length from public.record_roll_damage($1, 1.5, 'Test water damage')`, [ids.roll]))
    expect(Number(r.remaining_length)).toBeGreaterThan(0)
    const q = await asUser(U.warehouse, (tx) =>
      one<{ q: number }>(tx, `select public.adjust_piece_stock($1, $2, 1, 'Test count') as q`, [ids.pieceItem, ids.wh2]))
    expect(q.q).toBe(1)
  })

  it('classifies short rolls as remnants using the configured threshold', async () => {
    const remaining = await asUser(U.warehouse, (tx) => one<{ r: string }>(tx, 'select remaining_length::text as r from public.rolls where id = $1', [ids.roll]))
    const r = await asUser(U.warehouse, (tx) =>
      one<{ status: string }>(tx, `select status from public.adjust_roll_length($1, 1.5, 'Test re-measure')`, [ids.roll]))
    expect(Number(remaining.r)).toBeGreaterThan(1.5)
    expect(r.status).toBe('remnant')
  })

  it('reconciles roll balances with the movement journal', async () => {
    const check = await asUser(U.warehouse, (tx) =>
      one<{ journal: string; remaining: string }>(tx,
        `select (select sum(quantity_delta) from public.stock_movements where roll_id = r.id and movement_type not in ('transfer_out', 'transfer_in'))::text as journal,
                r.remaining_length::text as remaining
           from public.rolls r where r.id = $1`, [ids.roll]))
    expect(Number(check.journal)).toBe(Number(check.remaining))
  })
})

describe('product save RPC and UI views', () => {
  const payload = (overrides: Record<string, unknown> = {}, variantOverrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      code: 'TSAVE',
      name: 'Test Saved Product',
      category_id: ids.category,
      unit_id: ids.meterUnit,
      tax_rate_id: ids.tax,
      variants: [{ sku: 'TSAVE-1', retail_price: 100, wholesale_price: 90, ...variantOverrides }],
      ...overrides,
    })

  it('creates a product with variants and prices atomically', async () => {
    await asUser(U.owner, async (tx) => {
      ids.category = (await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Linen fabrics'`)).id
      ids.meterUnit = (await one<{ id: string }>(tx, `select id from public.units where code = 'meter'`)).id
    })
    ids.saved = (await asUser(U.owner, (tx) => one<{ id: string }>(tx, 'select public.save_product($1::jsonb) as id', [payload()]))).id
    const v = await asUser(U.cashier, (tx) =>
      one<{ sku: string; retail_price: number; wholesale_price: number; stock_quantity: number }>(
        tx, `select sku, retail_price::float8 as retail_price, wholesale_price::float8 as wholesale_price, stock_quantity::float8 as stock_quantity
               from public.variant_stock where product_id = $1`, [ids.saved]))
    expect(v).toEqual({ sku: 'TSAVE-1', retail_price: 100, wholesale_price: 90, stock_quantity: 0 })
  })

  it('updates a product, keeps price history and needs pricing.manage only for price changes', async () => {
    const variant = await asUser(U.owner, (tx) => one<{ id: string }>(tx, 'select id from public.product_variants where product_id = $1', [ids.saved]))
    await asUser(U.owner, (tx) =>
      tx.query('select public.save_product($1::jsonb)', [payload({ id: ids.saved, name: 'Renamed' }, { id: variant.id, retail_price: 110 })]))
    const prices = await asUser(U.owner, (tx) =>
      rows<{ price: string }>(tx, `select price from public.product_prices where variant_id = $1 and tier = 'retail' order by created_at`, [variant.id]))
    expect(prices.map((p) => p.price)).toEqual(['100.00', '110.00'])

    // A manager role without pricing.manage does not exist by default, so simulate it:
    await db.query(`delete from public.role_permissions where role = 'manager' and permission_code = 'pricing.manage'`)
    await createAuthUser(db, '00000000-0000-4000-8000-000000000006', 'manager@example.test')
    await asUser(U.owner, (tx) => tx.query(`select public.add_staff_member('manager@example.test', 'Test Manager', 'manager')`))
    const mgr = '00000000-0000-4000-8000-000000000006'
    await asUser(mgr, (tx) =>
      tx.query('select public.save_product($1::jsonb)', [payload({ id: ids.saved, name: 'Renamed Again' }, { id: variant.id, retail_price: 110 })]))
    await expectError(
      asUser(mgr, (tx) =>
        tx.query('select public.save_product($1::jsonb)', [payload({ id: ids.saved }, { id: variant.id, retail_price: 120 })])),
      /pricing.manage/,
    )
    const name = await asUser(U.owner, (tx) => one<{ name: string }>(tx, 'select name from public.products where id = $1', [ids.saved]))
    expect(name.name).toBe('Renamed Again') // failed call rolled back entirely
    await db.query(`insert into public.role_permissions (role, permission_code) values ('manager', 'pricing.manage')`)
  })

  it('rejects products without variants and cashier saves', async () => {
    await expectError(asUser(U.owner, (tx) => tx.query('select public.save_product($1::jsonb)', [payload({ variants: [] })])), /at least one variant/)
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.save_product($1::jsonb)', [payload({ code: 'X2' }, { sku: 'X2-1' })])), /catalog.manage/)
  })

  it('exposes RLS-filtered detail views', async () => {
    const rollsForCashier = await asUser(U.cashier, (tx) => rows<{ location_type: string }>(tx, 'select * from public.roll_details'))
    expect(rollsForCashier.every((r) => r.location_type === 'retail')).toBe(true) // the test roll is now in warehouse WH2
    const rollsForOwner = await asUser(U.owner, (tx) => rows(tx, 'select * from public.roll_details'))
    expect(rollsForOwner.length).toBeGreaterThan(0)
    const rollsForOutsider = await asUser(U.outsider, (tx) => rows(tx, 'select * from public.roll_details'))
    expect(rollsForOutsider).toEqual([])
    const movements = await asUser(U.warehouse, (tx) => rows<{ movement_type: string }>(tx, 'select movement_type from public.stock_movement_details'))
    expect(movements.length).toBeGreaterThan(5)
    const staff = await asUser(U.owner, (tx) => rows<{ email: string }>(tx, 'select email from public.list_staff()'))
    expect(staff.map((s) => s.email)).toContain('cashier@example.test')
    await expectError(asUser(U.cashier, (tx) => tx.query('select * from public.list_staff()')), /users.view/)
  })
})

describe('security hardening (migration 0010)', () => {
  it('removes all table privileges from anon', async () => {
    const r = await rows<{ relname: string }>(
      db,
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'v')
          and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('anon', c.oid, 'INSERT')
               or has_table_privilege('anon', c.oid, 'UPDATE') or has_table_privilege('anon', c.oid, 'DELETE'))`,
    )
    expect(r).toEqual([])
  })

  it('keeps discount-limit and bulk-rule management working for permitted roles only', async () => {
    await asUser(U.owner, (tx) => tx.query(`update public.role_discount_limits set max_discount_percent = 6 where role = 'cashier'`))
    const r = await asUser(U.cashier, (tx) => tx.query(`update public.role_discount_limits set max_discount_percent = 50 where role = 'cashier'`))
    expect(r.affectedRows).toBe(0)
    const limit = await asUser(U.owner, (tx) => one<{ v: string }>(tx, `select max_discount_percent::text as v from public.role_discount_limits where role = 'cashier'`))
    expect(limit.v).toBe('6.00')
  })
})

// ---------------------------------------------------------------------------
// Retail vs warehouse inventory, location security and the transfer workflow
// (PGlite + Supabase shim — NOT hosted Supabase)
// ---------------------------------------------------------------------------
describe('retail / warehouse locations and transfers', () => {
  const MGR = '00000000-0000-4000-8000-000000000006' // created in the product-save tests above
  const total = async (variantId: string | undefined) => {
    const r = await one<{ located: string; in_transit: string }>(
      db,
      `select (select coalesce(sum(quantity), 0) from public.piece_stock where variant_id = $1)::text as located,
              (select coalesce(sum(i.quantity), 0) from public.stock_transfer_items i join public.stock_transfers t on t.id = i.transfer_id
                where t.status = 'dispatched' and i.variant_id = $1)::text as in_transit`,
      [variantId],
    )
    return Number(r.located) + Number(r.in_transit)
  }
  const sale = (channel: string, warehouseId: string | undefined, quantity = 1) =>
    JSON.stringify({ channel, customer_id: channel === 'wholesale' ? ids.customer : undefined, lines: [{ variant_id: ids.pieceItem, warehouse_id: warehouseId, quantity }] })

  it('seeds the requested brands and editable brand/category links', async () => {
    const brands = await asUser(U.cashier, (tx) => rows<{ name: string }>(tx, 'select name from public.brands order by sort_order'))
    expect(brands.map((b) => b.name)).toEqual(['Ramraj', 'Jansons', 'Poomex', 'Uthayam', 'Everyday', 'Uthsav', 'Bamboo', 'RoyalKing'])
    const dhotiBrands = await asUser(U.owner, (tx) =>
      rows<{ name: string }>(tx, `select b.name from public.brand_categories bc join public.brands b on b.id = bc.brand_id
                                   join public.product_categories c on c.id = bc.category_id where c.name = 'Dhotis' order by b.name`))
    expect(dhotiBrands.map((b) => b.name)).toEqual(['Everyday', 'Ramraj', 'Uthayam', 'Uthsav'])
    const sizes = await asUser(U.owner, (tx) =>
      rows<{ value: string }>(tx, `select av.value from public.attribute_values av join public.attribute_value_categories s on s.attribute_value_id = av.id
                                    join public.product_categories c on c.id = s.category_id where c.name = 'Vests' order by av.sort_order`))
    expect(sizes.map((s) => s.value)).toEqual(['S', 'M', 'L', 'XL', 'XXL', 'XXXL'])
    await expectError(asUser(U.cashier, (tx) => tx.query(`insert into public.brands (organization_id, name) values ($1, 'X')`, [ids.org])), /row-level security/)
  })

  it('keeps warehouse stock invisible to cashiers (RLS), including via views and RPCs', async () => {
    await asUser(U.warehouse, (tx) => tx.query('select public.receive_pieces($1, $2, 50)', [ids.pieceItem, ids.wh2]))
    const cashierStock = await asUser(U.cashier, (tx) => rows<{ warehouse_id: string }>(tx, 'select warehouse_id from public.piece_stock'))
    expect(cashierStock.every((r) => r.warehouse_id === ids.wh1)).toBe(true)
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.piece_stock where warehouse_id = $1', [ids.wh2]))).toEqual([])
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.warehouses where id = $1', [ids.wh2]))).toEqual([])
    expect(await asUser(U.cashier, (tx) => rows(tx, `select * from public.stock_movements where warehouse_id = $1`, [ids.wh2]))).toEqual([])
    const locs = await asUser(U.cashier, (tx) => rows<{ code: string }>(tx, 'select code from public.my_locations()'))
    expect(locs.map((l) => l.code)).toEqual(['WH1'])
    const vs = await asUser(U.cashier, (tx) =>
      one<{ warehouse_quantity: number; retail_quantity: number }>(tx, 'select warehouse_quantity::float8 as warehouse_quantity, retail_quantity::float8 as retail_quantity from public.variant_stock where variant_id = $1', [ids.pieceItem]))
    expect(vs.warehouse_quantity).toBe(0)
    const ownerVs = await asUser(U.owner, (tx) =>
      one<{ warehouse_quantity: number }>(tx, 'select warehouse_quantity::float8 as warehouse_quantity from public.variant_stock where variant_id = $1', [ids.pieceItem]))
    expect(ownerVs.warehouse_quantity).toBeGreaterThanOrEqual(50)
  })

  it('restricts retail sales to retail stock and wholesale sales to warehouse stock', async () => {
    await asUser(U.owner, (tx) => tx.query(`select public.set_variant_price($1, 'wholesale', 1000)`, [ids.pieceItem]))
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [sale('retail', ids.wh2)])), /do not have access|retail sales must use retail shop stock/)
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [sale('wholesale', ids.wh1)])), /sales.wholesale/)
    // Manager without an assignment to WH2 cannot sell from it.
    await expectError(asUser(MGR, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [sale('wholesale', ids.wh2)])), /do not have access/)
    await asUser(U.owner, (tx) => tx.query('select public.set_staff_locations($1, $2::uuid[])', [MGR, `{${ids.wh1},${ids.wh2}}`]))
    await expectError(asUser(MGR, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [sale('wholesale', ids.wh1)])), /wholesale sales must use warehouse stock/)
    await expectError(asUser(MGR, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [sale('retail', ids.wh2)])), /retail sales must use retail shop stock/)
    const before = await asUser(U.owner, (tx) => one<{ q: number }>(tx, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [ids.pieceItem, ids.wh2]))
    await asUser(MGR, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [sale('wholesale', ids.wh2, 5)]))
    const after = await asUser(U.owner, (tx) => one<{ q: number }>(tx, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [ids.pieceItem, ids.wh2]))
    expect(after.q).toBe(before.q - 5)
  })

  it('limits warehouse staff to assigned locations', async () => {
    const wh3 = (await asUser(U.owner, (tx) =>
      one<{ id: string }>(tx, `insert into public.warehouses (organization_id, code, name) values ($1, 'WH3', 'Test Warehouse 3') returning id`, [ids.org]))).id
    ids.wh3 = wh3
    await asUser(U.owner, (tx) => tx.query('select public.receive_pieces($1, $2, 7)', [ids.pieceItem, wh3]))
    await expectError(asUser(U.warehouse, (tx) => tx.query('select public.receive_pieces($1, $2, 1)', [ids.pieceItem, wh3])), /do not have access/)
    expect(await asUser(U.warehouse, (tx) => rows(tx, 'select * from public.piece_stock where warehouse_id = $1', [wh3]))).toEqual([])
    await expectError(asUser(U.owner, (tx) => tx.query('select public.set_staff_locations($1, $2::uuid[])', [U.cashier, `{${wh3}}`])), /Cashiers can only be assigned to retail/)
    // Owner and accountant see every location; accountant still cannot change stock.
    expect((await asUser(U.owner, (tx) => rows(tx, 'select * from public.piece_stock where warehouse_id = $1', [wh3]))).length).toBe(1)
    expect((await asUser(U.accountant, (tx) => rows(tx, 'select * from public.piece_stock where warehouse_id = $1', [wh3]))).length).toBe(1)
    await expectError(asUser(U.accountant, (tx) => tx.query('select public.receive_pieces($1, $2, 1)', [ids.pieceItem, wh3])), /inventory.receive/)
  })

  it('runs request → approve → dispatch → receive and preserves total stock', async () => {
    const totalBefore = await total(ids.pieceItem)
    const req = () =>
      asUser(U.warehouse, (tx) =>
        one<{ id: string }>(tx, `select public.request_stock_transfer($1, $2, $3::jsonb, null, 'Monthly replenishment', 'test-key-0001') as id`, [
          ids.wh2, ids.wh1, JSON.stringify([{ variant_id: ids.pieceItem, quantity: 20 }]),
        ]))
    const t1 = await req()
    const t2 = await req() // duplicate submission with the same key
    expect(t2.id).toBe(t1.id)
    expect((await one<{ n: string }>(db, `select count(*)::text as n from public.stock_transfers where request_key = 'test-key-0001'`)).n).toBe('1')

    await expectError(asUser(U.warehouse, (tx) => tx.query('select public.dispatch_stock_transfer($1)', [t1.id])), /Only approved/)
    await expectError(asUser(U.warehouse, (tx) => tx.query('select public.approve_stock_transfer($1)', [t1.id])), /transfers.approve/)
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.approve_stock_transfer($1)', [t1.id])), /transfers.approve/)
    await asUser(MGR, (tx) => tx.query('select public.approve_stock_transfer($1)', [t1.id]))
    await expectError(asUser(MGR, (tx) => tx.query('select public.approve_stock_transfer($1)', [t1.id])), /Only requested/)
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.dispatch_stock_transfer($1)', [t1.id])), /inventory.transfer/)

    const wh2Before = (await one<{ q: number }>(db, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [ids.pieceItem, ids.wh2])).q
    await asUser(U.warehouse, (tx) => tx.query('select public.dispatch_stock_transfer($1)', [t1.id]))
    await expectError(asUser(U.warehouse, (tx) => tx.query('select public.dispatch_stock_transfer($1)', [t1.id])), /Only approved/)
    const wh2After = (await one<{ q: number }>(db, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [ids.pieceItem, ids.wh2])).q
    expect(wh2After).toBe(wh2Before - 20)
    expect(await total(ids.pieceItem)).toBe(totalBefore) // 20 pieces in transit

    const wh1Before = (await one<{ q: number }>(db, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [ids.pieceItem, ids.wh1])).q
    await asUser(U.warehouse, (tx) => tx.query('select public.receive_stock_transfer($1)', [t1.id]))
    await expectError(asUser(U.warehouse, (tx) => tx.query('select public.receive_stock_transfer($1)', [t1.id])), /Only dispatched/)
    const wh1After = (await one<{ q: number }>(db, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [ids.pieceItem, ids.wh1])).q
    expect(wh1After).toBe(wh1Before + 20)
    expect(await total(ids.pieceItem)).toBe(totalBefore)

    const detail = await asUser(U.owner, (tx) =>
      one<{ status: string; requested_by_name: string; approved_by_name: string; dispatched_by_name: string; received_by_name: string; total_pieces: string }>(
        tx, 'select status, requested_by_name, approved_by_name, dispatched_by_name, received_by_name, total_pieces::text from public.stock_transfer_details where id = $1', [t1.id]))
    expect(detail).toMatchObject({ status: 'received', requested_by_name: 'Test Storekeeper', approved_by_name: 'Test Manager', total_pieces: '20.000' })
    const moves = await one<{ n: string }>(db, `select count(*)::text as n from public.stock_movements where reference_id = $1`, [t1.id])
    expect(moves.n).toBe('2') // both sides recorded
  })

  it('refuses to dispatch more than available (no negative stock) and leaves the transfer approved', async () => {
    const t = await asUser(U.owner, (tx) =>
      one<{ id: string }>(tx, `select public.request_stock_transfer($1, $2, $3::jsonb) as id`, [ids.wh2, ids.wh1, JSON.stringify([{ variant_id: ids.pieceItem, quantity: 100000 }])]))
    await asUser(U.owner, (tx) => tx.query('select public.approve_stock_transfer($1)', [t.id]))
    const before = await total(ids.pieceItem)
    await expectError(asUser(U.warehouse, (tx) => tx.query('select public.dispatch_stock_transfer($1)', [t.id])), /Insufficient stock to dispatch/)
    expect(await total(ids.pieceItem)).toBe(before)
    expect((await one<{ s: string }>(db, 'select status::text as s from public.stock_transfers where id = $1', [t.id])).s).toBe('approved')
    await asUser(U.owner, (tx) => tx.query(`select public.reject_stock_transfer($1, 'Test: quantity too high')`, [t.id]))
    await expectError(asUser(U.warehouse, (tx) => tx.query('select public.dispatch_stock_transfer($1)', [t.id])), /Only approved/)
  })

  it('moves whole rolls through the workflow and blocks a roll in two open transfers', async () => {
    const rollRow = await asUser(U.warehouse, (tx) => one<{ id: string }>(tx, 'select id from public.receive_roll($1, $2, 40)', [ids.fabric, ids.wh2]))
    const t = await asUser(U.warehouse, (tx) =>
      one<{ id: string }>(tx, `select public.request_stock_transfer($1, $2, $3::jsonb) as id`, [ids.wh2, ids.wh1, JSON.stringify([{ variant_id: ids.fabric, roll_id: rollRow.id }])]))
    await expectError(
      asUser(U.warehouse, (tx) => tx.query(`select public.request_stock_transfer($1, $2, $3::jsonb)`, [ids.wh2, ids.wh1, JSON.stringify([{ variant_id: ids.fabric, roll_id: rollRow.id }])])),
      /already part of an open transfer/,
    )
    await expectError(
      asUser(U.warehouse, (tx) => tx.query(`select public.request_stock_transfer($1, $2, $3::jsonb)`, [ids.wh2, ids.wh1, JSON.stringify([{ variant_id: ids.fabric, quantity: 5 }])])),
      /transferred as whole rolls/,
    )
    await asUser(U.owner, (tx) => tx.query('select public.approve_stock_transfer($1)', [t.id]))
    await asUser(U.warehouse, (tx) => tx.query('select public.dispatch_stock_transfer($1)', [t.id]))
    const inTransit = await one<{ status: string }>(db, 'select status::text from public.rolls where id = $1', [rollRow.id])
    expect(inTransit.status).toBe('in_transit')
    await expectError(
      asUser(U.cashier, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [
        JSON.stringify({ channel: 'retail', lines: [{ variant_id: ids.fabric, warehouse_id: ids.wh1, roll_id: rollRow.id, quantity: 1 }] }),
      ])),
      /cannot be sold|not in the selected warehouse/,
    )
    await asUser(U.owner, (tx) => tx.query('select public.receive_stock_transfer($1)', [t.id]))
    const received = await one<{ status: string; warehouse_id: string; remaining: string }>(db, 'select status::text, warehouse_id, remaining_length::text as remaining from public.rolls where id = $1', [rollRow.id])
    expect(received).toEqual({ status: 'available', warehouse_id: ids.wh1, remaining: '40.000' })
  })

  it('tracks low stock per location with reorder levels', async () => {
    await asUser(U.warehouse, (tx) => tx.query('select public.set_reorder_level($1, $2, 100000)', [ids.pieceItem, ids.wh1]))
    const forCashier = await asUser(U.cashier, (tx) => rows<{ location_type: string }>(tx, 'select location_type from public.low_stock'))
    expect(forCashier.map((r) => r.location_type)).toEqual(['retail'])
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.set_reorder_level($1, $2, 5)', [ids.pieceItem, ids.wh1])), /inventory.adjust/)
    await asUser(U.warehouse, (tx) => tx.query('select public.set_reorder_level($1, $2, null)', [ids.pieceItem, ids.wh1]))
  })

  it('keeps size-specific stock per variant', async () => {
    const size = async (v: string) => (await asUser(U.owner, (tx) => one<{ id: string }>(tx, `select id from public.attribute_values where attribute = 'size' and value = $1`, [v]))).id
    const [s, m] = [await size('S'), await size('M')]
    const vestCat = (await asUser(U.owner, (tx) => one<{ id: string }>(tx, `select id from public.product_categories where name = 'Vests'`))).id
    const brand = (await asUser(U.owner, (tx) => one<{ id: string }>(tx, `select id from public.brands where name = 'Ramraj'`))).id
    const piece = (await asUser(U.owner, (tx) => one<{ id: string }>(tx, `select id from public.units where code = 'piece'`))).id
    const pid = (await asUser(U.owner, (tx) =>
      one<{ id: string }>(tx, 'select public.save_product($1::jsonb) as id', [JSON.stringify({
        code: 'TVEST', name: 'Test Vest', category_id: vestCat, brand_id: brand, unit_id: piece, tax_rate_id: ids.tax,
        variants: [{ sku: 'TVEST-S', size_id: s, retail_price: 10, purchase_cost: 6 }, { sku: 'TVEST-M', size_id: m, retail_price: 10 }],
      })]))).id
    const variants = await asUser(U.owner, (tx) => rows<{ id: string; sku: string }>(tx, 'select id, sku from public.product_variants where product_id = $1 order by sku', [pid]))
    await asUser(U.warehouse, async (tx) => {
      await tx.query('select public.receive_pieces($1, $2, 4)', [variants.find((v) => v.sku === 'TVEST-M')!.id, ids.wh1])
      await tx.query('select public.receive_pieces($1, $2, 9)', [variants.find((v) => v.sku === 'TVEST-S')!.id, ids.wh1])
    })
    const bySize = await asUser(U.owner, (tx) =>
      rows<{ size: string; q: number; brand_name: string }>(tx, `select size, quantity::float8 as q, brand_name from public.inventory_position where product_id = $1 order by size`, [pid]))
    expect(bySize).toEqual([{ size: 'M', q: 4, brand_name: 'Ramraj' }, { size: 'S', q: 9, brand_name: 'Ramraj' }])
    // Purchase cost: owner/accountant only.
    const cost = await asUser(U.accountant, (tx) => rows<{ unit_cost: number; stock_value: number }>(tx, `select unit_cost::float8, stock_value::float8 from public.inventory_position where product_id = $1 and size = 'S'`, [pid]))
    expect(cost).toEqual([{ unit_cost: 6, stock_value: 54 }])
    const cashierCost = await asUser(U.cashier, (tx) => rows<{ unit_cost: number | null }>(tx, `select unit_cost from public.inventory_position where product_id = $1`, [pid]))
    expect(cashierCost.every((r) => r.unit_cost === null)).toBe(true)
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.variant_costs'))).toEqual([])
  })

  it('keeps suggested prices out of the live catalogue until approved', async () => {
    await asUser(U.owner, (tx) => tx.query('select public.suggest_prices($1::jsonb)', [JSON.stringify([{ variant_id: ids.pieceItem, tier: 'wholesale', price: 999, source: 'test draft' }])]))
    const live = await asUser(U.cashier, (tx) => one<{ wholesale_price: number }>(tx, 'select wholesale_price::float8 as wholesale_price from public.variant_catalog where variant_id = $1', [ids.pieceItem]))
    expect(live.wholesale_price).toBe(1000) // unchanged: the suggestion is not live
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.price_suggestions'))).toEqual([])
    const s = await asUser(U.owner, (tx) => one<{ id: string }>(tx, `select id from public.price_suggestions where status = 'pending'`))
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.review_price_suggestion($1, true)', [s.id])), /pricing.manage/)
    await asUser(U.owner, (tx) => tx.query('select public.review_price_suggestion($1, true, 950)', [s.id]))
    const after = await asUser(U.cashier, (tx) => one<{ wholesale_price: number }>(tx, 'select wholesale_price::float8 as wholesale_price from public.variant_catalog where variant_id = $1', [ids.pieceItem]))
    expect(after.wholesale_price).toBe(950)
  })

  it('isolates organizations', async () => {
    // A second organization created directly (bootstrap allows only one) — test fixture only.
    const org2 = (await one<{ id: string }>(db, `insert into public.organizations (name) values ('Other Test Org') returning id`)).id
    const other = '00000000-0000-4000-8000-000000000009'
    await createAuthUser(db, other, 'other-owner@example.test')
    await db.query(`insert into public.profiles (id, organization_id, full_name, role) values ($1, $2, 'Other Owner', 'owner')`, [other, org2])
    const wOther = (await one<{ id: string }>(db, `insert into public.warehouses (organization_id, code, name) values ($1, 'OX', 'Other Warehouse') returning id`, [org2])).id
    expect(await asUser(other, (tx) => rows(tx, 'select * from public.piece_stock'))).toEqual([])
    expect(await asUser(other, (tx) => rows(tx, 'select * from public.products'))).toEqual([])
    expect(await asUser(other, (tx) => rows(tx, 'select * from public.warehouses where id = $1', [ids.wh2]))).toEqual([])
    expect(await asUser(U.owner, (tx) => rows(tx, 'select * from public.warehouses where id = $1', [wOther]))).toEqual([])
    await expectError(asUser(other, (tx) => tx.query('select public.receive_pieces($1, $2, 1)', [ids.pieceItem, wOther])), /Variant not found/)
    await expectError(asUser(U.owner, (tx) => tx.query('select public.receive_pieces($1, $2, 1)', [ids.pieceItem, wOther])), /Warehouse not found/)
    await expectError(
      asUser(other, (tx) => tx.query('select public.request_stock_transfer($1, $2, $3::jsonb)', [ids.wh2, ids.wh1, JSON.stringify([{ variant_id: ids.pieceItem, quantity: 1 }])])),
      /inventory.transfer|not found/,
    )
  })
})

describe('retail / wholesale GST billing (migration 0015)', () => {
  // All rates, HSN codes, GSTINs and prices here are SYNTHETIC TEST DATA.
  const MGR = '00000000-0000-4000-8000-000000000006'
  const gstin = (body: string) => body + gstinCheckChar(body)
  const G = { buyer29: gstin('29PQRST6789K1Z'), buyer33: gstin('33LMNOP4321Q1Z'), seller: gstin('29ABCDE1234F1Z') }
  const t: Record<string, string> = {}
  const bill = (user: string, payload: Record<string, unknown>) =>
    asUser(user, (tx) => one<{ id: string }>(tx, 'select public.create_sales_invoice($1::jsonb) as id', [JSON.stringify(payload)]))
  const lines = (invoiceId: string) =>
    asUser(U.owner, (tx) => rows<Record<string, string>>(tx,
      `select unit_price, gst_rate, taxable_value, cgst_amount, sgst_amount, igst_amount, line_total
         from public.sales_invoice_lines where invoice_id = $1 order by line_no`, [invoiceId]))
  const header = (invoiceId: string) =>
    asUser(U.owner, (tx) => one<Record<string, unknown>>(tx,
      `select channel, prices_include_tax, supply_type, place_of_supply_state_code, invoice_kind, tax_review_reasons,
              seller_gstin, taxable_amount, cgst_amount, sgst_amount, igst_amount, round_off, grand_total
         from public.sales_invoices where id = $1`, [invoiceId]))
  const line = (variant: string, warehouse: string, quantity = 1) => ({ variant_id: variant, warehouse_id: warehouse, quantity })

  beforeAll(async () => {
    await asUser(U.owner, async (tx) => {
      const piece = (await one<{ id: string }>(tx, `select id from public.units where code = 'piece'`)).id
      const cat = (await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Dhotis'`)).id
      const hsn = (await one<{ id: string }>(tx, `insert into public.hsn_codes (organization_id, code) values ($1, '9999') returning id`, [ids.org])).id
      for (const [key, rate, retail, wholesale, withHsn] of [
        ['p5', 5, 450, 400, true], ['p12', 12, 400, 350, true], ['p18', 18, 400, 350, true], ['noHsn', 5, 100, 90, false],
      ] as const) {
        t[`rate${key}`] = (await one<{ id: string }>(tx, `insert into public.tax_rates (organization_id, name, rate) values ($1, $2, $3) returning id`, [ids.org, `TEST GST ${key}`, rate])).id
        const p = await one<{ id: string }>(tx,
          `insert into public.products (organization_id, category_id, code, name, unit_id, hsn_code_id, tax_rate_id)
           values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [ids.org, cat, `TG-${key}`, `Test GST item ${key}`, piece, withHsn ? hsn : null, t[`rate${key}`]])
        t[`product${key}`] = p.id
        t[key] = (await one<{ id: string }>(tx, `insert into public.product_variants (organization_id, product_id, sku) values ($1, $2, $3) returning id`, [ids.org, p.id, `TG-${key}-1`])).id
        await tx.query(`select public.set_variant_price($1, 'retail', $2)`, [t[key], retail])
        await tx.query(`select public.set_variant_price($1, 'wholesale', $2)`, [t[key], wholesale])
        await tx.query('select public.receive_pieces($1, $2, 50)', [t[key], ids.wh1])
        await tx.query('select public.receive_pieces($1, $2, 50)', [t[key], ids.wh2])
      }
      const cust = (name: string, g: string | null, state: string | null) =>
        one<{ id: string }>(tx, `insert into public.customers (organization_id, name, business_name, customer_type, gstin, state_code)
                                 values ($1, $2, $2, 'wholesale', $3, $4) returning id`, [ids.org, name, g, state])
      t.b2b29 = (await cust('Test Trader Local', G.buyer29, null)).id
      t.b2b33 = (await cust('Test Trader Other State', G.buyer33, null)).id
      t.unregNoState = (await cust('Test Unregistered Buyer', null, null)).id
    })
  })

  it('bills retail at the GST-inclusive shelf price: the customer pays exactly the price', async () => {
    const inv = await bill(U.cashier, { channel: 'retail', lines: [line(t.p5!, ids.wh1!), line(t.p12!, ids.wh1!), line(t.p18!, ids.wh1!)] })
    expect(await lines(inv.id)).toEqual([
      { unit_price: '450.00', gst_rate: '5.00', taxable_value: '428.57', cgst_amount: '10.72', sgst_amount: '10.71', igst_amount: '0.00', line_total: '450.00' },
      { unit_price: '400.00', gst_rate: '12.00', taxable_value: '357.14', cgst_amount: '21.43', sgst_amount: '21.43', igst_amount: '0.00', line_total: '400.00' },
      { unit_price: '400.00', gst_rate: '18.00', taxable_value: '338.98', cgst_amount: '30.51', sgst_amount: '30.51', igst_amount: '0.00', line_total: '400.00' },
    ])
    expect(await header(inv.id)).toMatchObject({
      channel: 'retail', prices_include_tax: true, supply_type: 'intra_state', place_of_supply_state_code: '29',
      invoice_kind: 'b2c', tax_review_reasons: [], seller_gstin: G.seller,
      taxable_amount: '1124.69', cgst_amount: '62.66', sgst_amount: '62.65', round_off: '0.00', grand_total: '1250.00',
    })
    const ts = computeInvoice({
      lines: [[450, 5], [400, 12], [400, 18]].map(([price, rate], i) => ({
        key: String(i), description: '', hsnCode: '9999', uom: 'piece' as const, quantityMilli: toMilli(1),
        unitPricePaise: rupeesToPaise(price!), listPricePaise: rupeesToPaise(price!), priceSource: 'retail' as const, gstRateBp: percentToBp(rate!),
      })),
      supplyType: 'intra_state', pricesIncludeTax: true, roundOffToRupee: false,
    })
    expect(ts.totals.taxablePaise).toBe(112469)
    expect(ts.totals.grandTotalPaise).toBe(125000)
  })

  it('bills wholesale at the wholesale price with GST added on top (B2B, intra-state CGST + SGST)', async () => {
    const inv = await bill(MGR, { channel: 'wholesale', customer_id: t.b2b29, lines: [line(t.p5!, ids.wh2!), line(t.p12!, ids.wh2!), line(t.p18!, ids.wh2!)] })
    expect(await lines(inv.id)).toEqual([
      { unit_price: '400.00', gst_rate: '5.00', taxable_value: '400.00', cgst_amount: '10.00', sgst_amount: '10.00', igst_amount: '0.00', line_total: '420.00' },
      { unit_price: '350.00', gst_rate: '12.00', taxable_value: '350.00', cgst_amount: '21.00', sgst_amount: '21.00', igst_amount: '0.00', line_total: '392.00' },
      { unit_price: '350.00', gst_rate: '18.00', taxable_value: '350.00', cgst_amount: '31.50', sgst_amount: '31.50', igst_amount: '0.00', line_total: '413.00' },
    ])
    expect(await header(inv.id)).toMatchObject({
      channel: 'wholesale', prices_include_tax: false, supply_type: 'intra_state', invoice_kind: 'b2b',
      taxable_amount: '1100.00', grand_total: '1225.00', round_off: '0.00',
    })
  })

  it('charges IGST when the place of supply (buyer state from the GSTIN) is another state', async () => {
    const inv = await bill(MGR, { channel: 'wholesale', customer_id: t.b2b33, lines: [line(t.p18!, ids.wh2!, 2)] })
    expect(await header(inv.id)).toMatchObject({ supply_type: 'inter_state', place_of_supply_state_code: '33', invoice_kind: 'b2b' })
    expect(await lines(inv.id)).toEqual([
      { unit_price: '350.00', gst_rate: '18.00', taxable_value: '700.00', cgst_amount: '0.00', sgst_amount: '0.00', igst_amount: '126.00', line_total: '826.00' },
    ])
    const state = await asUser(U.owner, (tx) => one<{ state_code: string }>(tx, 'select state_code from public.customers where id = $1', [t.b2b33]))
    expect(state.state_code).toBe('33') // filled from the GSTIN
  })

  it('stops wholesale billing when the customer or place of supply is missing', async () => {
    await expectError(bill(MGR, { channel: 'wholesale', lines: [line(t.p5!, ids.wh2!)] }), /Select the wholesale customer/)
    await expectError(bill(MGR, { channel: 'wholesale', customer_id: t.unregNoState, lines: [line(t.p5!, ids.wh2!)] }), /Place of supply is missing/)
    const inv = await bill(MGR, { channel: 'wholesale', customer_id: t.unregNoState, place_of_supply_state_code: '29', lines: [line(t.p5!, ids.wh2!)] })
    expect(await header(inv.id)).toMatchObject({ invoice_kind: 'b2c', supply_type: 'intra_state', grand_total: '420.00' })
  })

  it('requires valid GSTINs, the business GSTIN and HSN codes for B2B invoices', async () => {
    await expectError(
      asUser(U.owner, (tx) => tx.query(`insert into public.customers (organization_id, name, gstin) values ($1, 'Bad', $2)`,
        [ids.org, G.buyer29.slice(0, 14) + (G.buyer29[14] === 'A' ? 'B' : 'A')])),
      /customers_gstin_checksum/,
    )
    await expectError(
      asUser(U.owner, (tx) => tx.query(`insert into public.customers (organization_id, name, gstin, state_code) values ($1, 'Mismatch', $2, '33')`, [ids.org, G.buyer29])),
      /customers_gstin_state/,
    )
    await expectError(
      asUser(U.owner, (tx) => tx.query(`insert into public.customers (organization_id, name, gstin, pan) values ($1, 'Pan', $2, 'ZZZZZ9999Z')`, [ids.org, G.buyer29])),
      /customers_gstin_pan/,
    )
    await expectError(bill(MGR, { channel: 'wholesale', customer_id: t.b2b29, lines: [line(t.noHsn!, ids.wh2!)] }), /HSN code/)
    // B2C wholesale may omit HSN.
    await bill(MGR, { channel: 'wholesale', customer_id: t.unregNoState, place_of_supply_state_code: '29', lines: [line(t.noHsn!, ids.wh2!)] })

    await asUser(U.owner, (tx) => tx.query('update public.business_settings set gstin = null'))
    try {
      await expectError(bill(MGR, { channel: 'wholesale', customer_id: t.b2b29, lines: [line(t.p5!, ids.wh2!)] }), /Business GSTIN is not set/)
      const retail = await bill(U.cashier, { channel: 'retail', lines: [line(t.p5!, ids.wh1!)] })
      expect(await header(retail.id)).toMatchObject({ seller_gstin: null, tax_review_reasons: ['seller_gstin_missing'] })
    } finally {
      await asUser(U.owner, (tx) => tx.query('update public.business_settings set gstin = $1', [G.seller]))
    }
  })

  it('uses the shop as retail place of supply and flags an explicit other state for review', async () => {
    const inv = await bill(U.cashier, { channel: 'retail', place_of_supply_state_code: '33', lines: [line(t.p18!, ids.wh1!)] })
    expect(await header(inv.id)).toMatchObject({ supply_type: 'inter_state', tax_review_reasons: ['retail_place_of_supply_differs'], grand_total: '400.00' })
    expect(await lines(inv.id)).toEqual([
      { unit_price: '400.00', gst_rate: '18.00', taxable_value: '338.98', cgst_amount: '0.00', sgst_amount: '0.00', igst_amount: '61.02', line_total: '400.00' },
    ])
  })

  it('never bills the same request twice (idempotency key)', async () => {
    const stock = () => asUser(U.owner, (tx) => one<{ q: number }>(tx, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [t.p12, ids.wh1]))
    const before = (await stock()).q
    const payload = { channel: 'retail', client_request_id: 'pos-test-req-0001', lines: [line(t.p12!, ids.wh1!, 3)] }
    const a = await bill(U.cashier, payload)
    const b = await bill(U.cashier, payload)
    expect(b.id).toBe(a.id)
    expect((await stock()).q).toBe(before - 3)
    const count = await asUser(U.owner, (tx) => one<{ n: number }>(tx, `select count(*)::int as n from public.sales_invoices where client_request_id = 'pos-test-req-0001'`))
    expect(count.n).toBe(1)
    await expectError(bill(MGR, { ...payload, channel: 'wholesale', customer_id: t.b2b29, lines: [line(t.p12!, ids.wh2!)] }), /already been used; start a new bill/)
  })

  it('lets the owner configure the tax basis per channel', async () => {
    await asUser(U.owner, (tx) => tx.query('update public.business_settings set wholesale_prices_include_tax = true'))
    try {
      const inv = await bill(MGR, { channel: 'wholesale', customer_id: t.b2b29, lines: [line(t.p5!, ids.wh2!)] })
      expect(await header(inv.id)).toMatchObject({ prices_include_tax: true, taxable_amount: '380.95', grand_total: '400.00' })
    } finally {
      await asUser(U.owner, (tx) => tx.query('update public.business_settings set wholesale_prices_include_tax = false'))
    }
    const r = await asUser(U.cashier, (tx) => tx.query('update public.business_settings set retail_prices_include_tax = false'))
    expect(r.affectedRows).toBe(0)
  })

  it('keeps an effective-dated, append-only history of GST rate changes', async () => {
    await expectError(asUser(U.owner, (tx) => tx.query('update public.tax_rates set rate = 7 where id = $1', [t.ratep5])), /set_tax_rate/)
    await expectError(asUser(U.cashier, (tx) => tx.query(`select public.set_tax_rate($1, 7, current_date, 'test')`, [t.ratep5])), /settings.manage/)
    await expectError(asUser(U.owner, (tx) => tx.query(`select public.set_tax_rate($1, 7, current_date - 1, 'test change')`, [t.ratep5])), /cannot be backdated/)
    await expectError(asUser(U.owner, (tx) => tx.query(`select public.set_tax_rate($1, 7, current_date + 30, '')`, [t.ratep5])), /reason/)
    // Scheduled for the future: today's invoices still use 5%.
    await asUser(U.owner, (tx) => tx.query(`select public.set_tax_rate($1, 7, (now() at time zone 'Asia/Kolkata')::date + 30, 'Test future change')`, [t.ratep5]))
    const sched = await asUser(U.cashier, (tx) => one<{ current_rate: string; next_rate: string }>(tx, 'select current_rate, next_rate from public.tax_rate_schedule where tax_rate_id = $1', [t.ratep5]))
    expect(sched).toEqual({ current_rate: '5.00', next_rate: '7.00' })
    const before = await bill(U.cashier, { channel: 'retail', lines: [line(t.p5!, ids.wh1!)] })
    expect((await lines(before.id))[0]!.gst_rate).toBe('5.00')
    // Effective today: applies immediately and is recorded.
    await asUser(U.owner, (tx) => tx.query(`select public.set_tax_rate($1, 12, (now() at time zone 'Asia/Kolkata')::date, 'Test immediate change')`, [t.ratenoHsn]))
    const after = await bill(U.cashier, { channel: 'retail', lines: [line(t.noHsn!, ids.wh1!)] })
    expect((await lines(after.id))[0]).toMatchObject({ gst_rate: '12.00', line_total: '100.00', taxable_value: '89.29' })
    const rate = await asUser(U.owner, (tx) => one<{ rate: string }>(tx, 'select rate from public.tax_rates where id = $1', [t.ratenoHsn]))
    expect(rate.rate).toBe('12.00')
    const history = await asUser(U.accountant, (tx) => rows<{ rate: string; note: string }>(tx, 'select rate, note from public.tax_rate_version_details where tax_rate_id = $1 order by id', [t.ratenoHsn]))
    expect(history).toEqual([{ rate: '5.00', note: 'Rate created' }, { rate: '12.00', note: 'Test immediate change' }])
    await expectError(db.query('update public.tax_rate_versions set rate = 1'), /append-only/)
    await expectError(asUser(U.owner, (tx) => tx.query(`insert into public.tax_rate_versions (organization_id, tax_rate_id, rate, effective_from) values ($1, $2, 1, current_date)`, [ids.org, t.ratep5])), /permission denied/)
  })

  it('audits product HSN / GST-rate changes', async () => {
    await asUser(U.owner, (tx) => tx.query('update public.products set tax_rate_id = $1 where id = $2', [t.ratep12, t.productnoHsn]))
    const h = await asUser(U.accountant, (tx) => rows<{ old_tax_rate_id: string | null; new_tax_rate_id: string }>(tx,
      'select old_tax_rate_id, new_tax_rate_id from public.product_tax_history where product_id = $1 order by id', [t.productnoHsn]))
    expect(h).toEqual([{ old_tax_rate_id: null, new_tax_rate_id: t.ratenoHsn }, { old_tax_rate_id: t.ratenoHsn, new_tax_rate_id: t.ratep12 }])
    expect(await asUser(U.outsider, (tx) => rows(tx, 'select * from public.product_tax_history'))).toEqual([])
  })
})

describe('wholesale financial isolation (migration 0016)', () => {
  // Uses the wholesale credit invoice, wholesale customer and retail invoices created above. SYNTHETIC TEST DATA.
  it('shows cashiers retail invoices only — never wholesale invoices, lines, payments or balances', async () => {
    const channels = await asUser(U.cashier, (tx) => rows<{ channel: string }>(tx, 'select distinct channel::text as channel from public.sales_invoices'))
    expect(channels).toEqual([{ channel: 'retail' }])
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.sales_invoices where id = $1', [ids.creditInvoice]))).toEqual([])
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.sales_invoice_lines where invoice_id = $1', [ids.creditInvoice]))).toEqual([])
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.invoice_balances where invoice_id = $1', [ids.creditInvoice]))).toEqual([])
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.payments where invoice_id = $1', [ids.creditInvoice]))).toEqual([])
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.payment_allocations where invoice_id = $1', [ids.creditInvoice]))).toEqual([])
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.payment_details where invoice_id = $1', [ids.creditInvoice]))).toEqual([])
    // No credit outstanding of any kind: wholesale invoices are invisible and the ledger needs credit.view.
    const open = await asUser(U.cashier, (tx) =>
      one<{ n: number; total: string | null }>(tx, `select count(*)::int as n, sum(outstanding)::text as total from public.invoice_balances where is_credit_sale and status = 'issued'`))
    expect(open).toEqual({ n: 0, total: null })
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.customer_ledger_entries'))).toEqual([])
    await expectError(asUser(U.cashier, (tx) => tx.query('select * from public.calculate_invoice_interest($1)', [ids.creditInvoice])), /credit.view/)
  })

  it('hides wholesale customers and their agreed prices from cashiers', async () => {
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.customers where id = $1', [ids.customer]))).toEqual([])
    const types = await asUser(U.cashier, (tx) => rows<{ t: string }>(tx, 'select distinct customer_type::text as t from public.customers'))
    expect(types.every((r) => r.t === 'retail')).toBe(true)
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.customer_balances where customer_id = $1', [ids.customer]))).toEqual([])
    await asUser(U.owner, (tx) => tx.query(
      `insert into public.customer_prices (organization_id, customer_id, variant_id, price) values ($1, $2, $3, 99) on conflict do nothing`,
      [ids.org, ids.customer, ids.pieceItem]))
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.customer_prices where customer_id = $1', [ids.customer]))).toEqual([])
    expect((await asUser(U.owner, (tx) => rows(tx, 'select * from public.customer_prices where customer_id = $1', [ids.customer]))).length).toBe(1)
    await expectError(
      asUser(U.cashier, (tx) => tx.query(`insert into public.customers (organization_id, name, customer_type) values ($1, 'Test W', 'wholesale')`, [ids.org])),
      /row-level security/,
    )
    const r = await asUser(U.cashier, (tx) => tx.query(`update public.customers set name = 'renamed' where id = $1`, [ids.customer]))
    expect(r.affectedRows).toBe(0)
  })

  it('refuses wholesale payments and wholesale-customer bills from cashiers via the API', async () => {
    await expectError(asUser(U.cashier, (tx) => tx.query(`select public.record_payment('cash', 1, null, $1)`, [ids.creditInvoice])), /Invoice not found/)
    await expectError(asUser(U.cashier, (tx) => tx.query(`select public.record_payment('cash', 1, $1)`, [ids.customer])), /Customer not found/)
    await expectError(
      asUser(U.cashier, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [
        JSON.stringify({ channel: 'retail', customer_id: ids.customer, lines: [{ variant_id: ids.pieceItem, warehouse_id: ids.wh1, quantity: 1 }] }),
      ])),
      /Customer not found/,
    )
  })

  it('keeps complete financial visibility for the owner and accountant', async () => {
    for (const user of [U.owner, U.accountant]) {
      const ch = await asUser(user, (tx) => rows<{ channel: string }>(tx, 'select distinct channel::text as channel from public.sales_invoices order by 1'))
      expect(ch).toEqual([{ channel: 'retail' }, { channel: 'wholesale' }])
      expect((await asUser(user, (tx) => rows(tx, 'select * from public.customer_ledger_entries where customer_id = $1', [ids.customer]))).length).toBeGreaterThan(0)
      expect((await asUser(user, (tx) => rows(tx, 'select * from public.payments where invoice_id = $1', [ids.creditInvoice]))).length).toBeGreaterThan(0)
      const bal = await asUser(user, (tx) => one<{ balance: string }>(tx, 'select balance from public.customer_balances where customer_id = $1', [ids.customer]))
      expect(Number(bal.balance)).toBeGreaterThan(0)
    }
  })

  it('still isolates organizations for finance staff', async () => {
    const other = '00000000-0000-4000-8000-000000000009' // owner of the second test organization (created above)
    expect(await asUser(other, (tx) => rows(tx, 'select * from public.sales_invoices'))).toEqual([])
    expect(await asUser(other, (tx) => rows(tx, 'select * from public.customer_ledger_entries'))).toEqual([])
    expect(await asUser(other, (tx) => rows(tx, 'select * from public.customers'))).toEqual([])
  })
})

describe('GST configuration is required before billing (no rate is ever assumed)', () => {
  it('stops an invoice for a product without a GST rate, and when the business state code is missing', async () => {
    const variant = await asUser(U.owner, async (tx) => {
      const piece = (await one<{ id: string }>(tx, `select id from public.units where code = 'piece'`)).id
      const cat = (await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Lungi'`)).id
      const p = await one<{ id: string }>(tx, `insert into public.products (organization_id, category_id, code, name, unit_id) values ($1, $2, 'TG-NORATE', 'Test no-rate item', $3) returning id`, [ids.org, cat, piece])
      const v = (await one<{ id: string }>(tx, `insert into public.product_variants (organization_id, product_id, sku) values ($1, $2, 'TG-NORATE-1') returning id`, [ids.org, p.id])).id
      await tx.query(`select public.set_variant_price($1, 'retail', 100)`, [v])
      await tx.query('select public.receive_pieces($1, $2, 5)', [v, ids.wh1])
      return v
    })
    const payload = JSON.stringify({ channel: 'retail', lines: [{ variant_id: variant, warehouse_id: ids.wh1, quantity: 1 }] })
    await expectError(asUser(U.cashier, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [payload])), /no GST rate is configured/)
    const stock = await asUser(U.owner, (tx) => one<{ q: number }>(tx, 'select quantity as q from public.piece_stock where variant_id = $1', [variant]))
    expect(stock.q).toBe(5) // nothing deducted

    await asUser(U.owner, (tx) => tx.query('update public.business_settings set gstin = null, state_code = null'))
    try {
      await expectError(
        asUser(U.cashier, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [JSON.stringify({ channel: 'retail', lines: [{ variant_id: ids.pieceItem, warehouse_id: ids.wh1, quantity: 1 }] })])),
        /business state code/,
      )
    } finally {
      const body = '29ABCDE1234F1Z'
      await asUser(U.owner, (tx) => tx.query('update public.business_settings set state_code = $1, gstin = $2', ['29', body + gstinCheckChar(body)]))
    }
  })
})

describe('cashiers cannot infer wholesale financial information (migration 0016, create_sales_invoice v4)', () => {
  // SYNTHETIC TEST DATA. A random UUID stands for "a customer that does not exist".
  const MGR = '00000000-0000-4000-8000-000000000006'
  const MISSING = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
  const x: Record<string, string> = {}
  const failure = async (user: string, payload: Record<string, unknown>) => {
    try {
      await asUser(user, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [JSON.stringify(payload)]))
      return null
    } catch (e) {
      return { message: (e as Error).message, code: (e as { code?: string }).code }
    }
  }
  const retailLine = (quantity = 1) => [{ variant_id: x.item, warehouse_id: ids.wh1, quantity }]

  beforeAll(async () => {
    await asUser(U.owner, async (tx) => {
      const piece = (await one<{ id: string }>(tx, `select id from public.units where code = 'piece'`)).id
      const cat = (await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Vests'`)).id
      const p = await one<{ id: string }>(tx, `insert into public.products (organization_id, category_id, code, name, unit_id, hsn_code_id, tax_rate_id)
                                               values ($1, $2, 'TG-LEAK', 'Test leak item', $3, $4, $5) returning id`, [ids.org, cat, piece, ids.hsn, ids.tax])
      x.item = (await one<{ id: string }>(tx, `insert into public.product_variants (organization_id, product_id, sku) values ($1, $2, 'TG-LEAK-1') returning id`, [ids.org, p.id])).id
      await tx.query(`select public.set_variant_price($1, 'retail', 1000)`, [x.item])
      await tx.query(`select public.set_variant_price($1, 'wholesale', 900)`, [x.item])
      await tx.query('select public.receive_pieces($1, $2, 100)', [x.item, ids.wh1])
      await tx.query('select public.receive_pieces($1, $2, 100)', [x.item, ids.wh2])
      // A RETAIL-type credit customer who also has a WHOLESALE credit invoice (billed by the owner).
      x.mixed = (await one<{ id: string }>(tx, `insert into public.customers (organization_id, name, customer_type, state_code, credit_allowed, credit_limit)
                                                 values ($1, 'Test Mixed Buyer', 'retail', '29', true, 5000) returning id`, [ids.org])).id
      x.wholesaleInv = (await one<{ id: string }>(tx, 'select public.create_sales_invoice($1::jsonb) as id', [JSON.stringify({
        channel: 'wholesale', customer_id: x.mixed, is_credit_sale: true, lines: [{ variant_id: x.item, warehouse_id: ids.wh2, quantity: 4 }],
      })])).id // 4 × 900 + 5% = 3780 outstanding, all of it wholesale
    })
  })

  it('reports a wholesale customer exactly like a non-existent one, before any credit or GST check', async () => {
    for (const extra of [{}, { is_credit_sale: true }, { is_credit_sale: true, lines: [{ variant_id: x.item, warehouse_id: ids.wh1, quantity: 99 }] }]) {
      const real = await failure(U.cashier, { channel: 'retail', customer_id: ids.customer, lines: retailLine(), ...extra })
      const missing = await failure(U.cashier, { channel: 'retail', customer_id: MISSING, lines: retailLine(), ...extra })
      expect(real).toEqual({ message: 'Customer not found or inactive', code: 'P0002' })
      expect(real).toEqual(missing)
    }
    // The owner still gets the real, detailed credit-limit error for the same customer.
    const owner = await failure(U.owner, { channel: 'retail', customer_id: ids.customer, is_credit_sale: true, lines: [{ variant_id: x.item, warehouse_id: ids.wh1, quantity: 99 }] })
    expect(owner?.message).toMatch(/Credit limit exceeded \(outstanding [\d.]+, this bill [\d.]+, limit [\d.]+\)/)
  })

  it('never shows outstanding amounts to a cashier, even for a retail customer with wholesale debt', async () => {
    // Visible retail customer; 3780 outstanding comes from a wholesale invoice the cashier cannot see.
    expect((await asUser(U.cashier, (tx) => rows(tx, 'select id from public.customers where id = $1', [x.mixed]))).length).toBe(1)
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select id from public.sales_invoices where id = $1', [x.wholesaleInv]))).toEqual([])
    const cashier = await failure(U.cashier, { channel: 'retail', customer_id: x.mixed, is_credit_sale: true, lines: retailLine(2) })
    expect(cashier).toEqual({ message: 'Credit is not available for this customer; ask the owner or accountant', code: 'P0001' })
    expect(cashier?.message).not.toMatch(/\d/)
    const owner = await failure(U.owner, { channel: 'retail', customer_id: x.mixed, is_credit_sale: true, lines: retailLine(2) })
    expect(owner?.message).toBe('Credit limit exceeded (outstanding 3780.00, this bill 2000.00, limit 5000.00)')
    // A sale within the limit still works for the cashier (retail credit billing preserved).
    await asUser(U.owner, (tx) => tx.query('update public.customers set credit_limit = 100000 where id = $1', [x.mixed]))
    const ok = await asUser(U.cashier, (tx) => one<{ id: string }>(tx, 'select public.create_sales_invoice($1::jsonb) as id', [
      JSON.stringify({ channel: 'retail', customer_id: x.mixed, is_credit_sale: true, lines: retailLine(1) })]))
    expect(ok.id).toBeTruthy()
  })

  it('does not reveal overdue wholesale invoices to a cashier', async () => {
    await db.query(`update public.sales_invoices set due_date = invoice_date - 1 where id = $1`, [x.wholesaleInv]) // test fixture (superuser)
    await asUser(U.owner, (tx) => tx.query('update public.business_settings set block_credit_when_overdue = true'))
    try {
      const cashier = await failure(U.cashier, { channel: 'retail', customer_id: x.mixed, is_credit_sale: true, lines: retailLine(1) })
      expect(cashier).toEqual({ message: 'Credit is not available for this customer; ask the owner or accountant', code: 'P0001' })
      const owner = await failure(U.owner, { channel: 'retail', customer_id: x.mixed, is_credit_sale: true, lines: retailLine(1) })
      expect(owner?.message).toBe('Customer has overdue invoices; credit is blocked')
    } finally {
      await asUser(U.owner, (tx) => tx.query('update public.business_settings set block_credit_when_overdue = false'))
    }
  })

  it('lets only the creator replay an idempotency key, with a neutral message for anyone else', async () => {
    await asUser(MGR, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [JSON.stringify({
      channel: 'wholesale', client_request_id: 'mgr-wholesale-key-01', customer_id: ids.customer, lines: [{ variant_id: x.item, warehouse_id: ids.wh2, quantity: 1 }],
    })]))
    const stockBefore = await one<{ q: number }>(db, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [x.item, ids.wh1])
    const cashier = await failure(U.cashier, { channel: 'retail', client_request_id: 'mgr-wholesale-key-01', lines: retailLine(1) })
    expect(cashier).toEqual({ message: 'This bill reference has already been used; start a new bill', code: '22023' })
    const unused = await failure(U.cashier, { channel: 'retail', client_request_id: 'mgr-wholesale-key-01', customer_id: MISSING, lines: retailLine(1) })
    expect(unused).toEqual(cashier) // same answer whatever else is sent: no channel, customer or amount
    const stockAfter = await one<{ q: number }>(db, 'select quantity as q from public.piece_stock where variant_id = $1 and warehouse_id = $2', [x.item, ids.wh1])
    expect(stockAfter.q).toBe(stockBefore.q)
    // Same channel, someone else's key: never handed back (it could belong to another user's bill).
    await asUser(U.owner, (tx) => tx.query('select public.create_sales_invoice($1::jsonb)', [JSON.stringify({
      channel: 'retail', client_request_id: 'owner-retail-key-01', customer_id: x.mixed, lines: retailLine(1),
    })]))
    expect(await failure(U.cashier, { channel: 'retail', client_request_id: 'owner-retail-key-01', lines: retailLine(1) })).toEqual(cashier)
  })

  it('cannot use the RLS helper functions as an oracle (other rows or other organizations)', async () => {
    const probe = (user: string, sql: string, id: string | undefined) => asUser(user, (tx) => one<{ r: boolean }>(tx, sql, [id]))
    expect((await probe(U.cashier, 'select app.invoice_is_retail($1) as r', x.wholesaleInv)).r).toBe(false)
    expect((await probe(U.cashier, 'select app.invoice_is_retail($1) as r', MISSING)).r).toBe(false)
    expect((await probe(U.cashier, 'select app.customer_is_retail($1) as r', ids.customer!)).r).toBe(false)
    expect((await probe(U.cashier, 'select app.customer_is_retail($1) as r', MISSING)).r).toBe(false)
    const other = '00000000-0000-4000-8000-000000000009' // owner of the second test organization
    expect((await probe(other, 'select app.customer_is_retail($1) as r', x.mixed)).r).toBe(false)
    expect((await probe(U.owner, 'select app.customer_is_retail($1) as r', x.mixed)).r).toBe(true)
  })

  it('keeps record_payment from confirming wholesale invoices or customers to a cashier', async () => {
    const pay = async (sql: string, params: unknown[]) => {
      try { await asUser(U.cashier, (tx) => tx.query(sql, params)); return null } catch (e) { return (e as Error).message }
    }
    expect(await pay(`select public.record_payment('cash', 1, null, $1)`, [x.wholesaleInv])).toBe(await pay(`select public.record_payment('cash', 1, null, $1)`, [MISSING]))
    expect(await pay(`select public.record_payment('cash', 1, $1)`, [ids.customer])).toBe(await pay(`select public.record_payment('cash', 1, $1)`, [MISSING]))
  })

  it('preserves owner, manager and accountant access', async () => {
    for (const user of [U.owner, MGR, U.accountant]) {
      const r = await asUser(user, (tx) => rows(tx, 'select id from public.sales_invoices where id = $1', [x.wholesaleInv]))
      expect(r).toHaveLength(1)
    }
  })
})
