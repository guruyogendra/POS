/**
 * POS payment flows on PGlite with the real migrations (migration 0017): cash with change,
 * dynamic UPI QR attempts, pending-until-verified UPI, UTR rules, gateway confirmation,
 * no over-payment, idempotency and role isolation.
 * NOT a test against hosted Supabase. All names, prices, rates, UPI IDs and UTRs are
 * SYNTHETIC TEST DATA ("merchantname@upi" is a placeholder).
 */
import type { PGlite, Transaction } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { gstinCheckChar } from '../../src/domain/gst'
import { computeInvoice } from '../../src/domain/invoice'
import { percentToBp, rupeesToPaise } from '../../src/domain/money'
import { toMilli } from '../../src/domain/quantity'
import { buildUpiUri } from '../../src/domain/upi'
import { as, createAuthUser, createTestDatabase, one, rows } from './pglite-harness'

const U = {
  owner: '00000000-0000-4000-8000-00000000c001',
  manager: '00000000-0000-4000-8000-00000000c002',
  cashier: '00000000-0000-4000-8000-00000000c003',
  accountant: '00000000-0000-4000-8000-00000000c004',
  warehouse: '00000000-0000-4000-8000-00000000c005',
  outsider: '00000000-0000-4000-8000-00000000c006',
}
let db: PGlite
const x: Record<string, string> = {}
const asUser = <T>(user: string, fn: (tx: Transaction) => Promise<T>) => as(db, 'authenticated', user, fn)
const call = <T>(user: string, sql: string, params: unknown[] = []) => asUser(user, (tx) => one<T>(tx, sql, params))
const fails = async (user: string, sql: string, params: unknown[] = []) => {
  try {
    await asUser(user, (tx) => tx.query(sql, params))
    return null
  } catch (e) {
    return (e as Error).message
  }
}
const invoice = (user: string, payload: Record<string, unknown>) =>
  call<{ id: string }>(user, 'select public.create_sales_invoice($1::jsonb) as id', [JSON.stringify(payload)]).then((r) => r.id)
const balance = (id: string) =>
  one<{ outstanding: string; paid: string }>(db, 'select outstanding::text, amount_paid::text as paid from public.invoice_balances where invoice_id = $1', [id])
let keySeq = 0
const key = () => `test-pay-key-${String(++keySeq).padStart(4, '0')}`

beforeAll(async () => {
  db = await createTestDatabase()
  for (const [name, id] of Object.entries(U)) await createAuthUser(db, id, `${name}@pay.test`)
  await asUser(U.owner, async (tx) => {
    x.org = (await one<{ id: string }>(tx, `select public.bootstrap_organization('Payment Test Org', 'Owner') as id`)).id
    for (const [name, role] of [['manager', 'manager'], ['cashier', 'cashier'], ['accountant', 'accountant'], ['warehouse', 'warehouse_staff']]) {
      await tx.query('select public.add_staff_member($1, $2, $3)', [`${name}@pay.test`, name, role])
    }
    const body = '29ABCDE1234F1Z'
    // Round-off is left at its DEFAULT (OFF since migration 0018) — exact paise everywhere.
    await tx.query(`update public.business_settings set state_code = '29', gstin = $1`, [body + gstinCheckChar(body)])
    const rate = (await one<{ id: string }>(tx, `insert into public.tax_rates (organization_id, name, rate) values ($1, 'TEST 5', 5) returning id`, [x.org])).id
    const hsn = (await one<{ id: string }>(tx, `insert into public.hsn_codes (organization_id, code) values ($1, '9999') returning id`, [x.org])).id
    const cat = (await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Dhotis'`)).id
    const piece = (await one<{ id: string }>(tx, `select id from public.units where code = 'piece'`)).id
    const p = await one<{ id: string }>(tx, `insert into public.products (organization_id, category_id, code, name, unit_id, hsn_code_id, tax_rate_id)
                                             values ($1, $2, 'TPAY', 'Test dhoti', $3, $4, $5) returning id`, [x.org, cat, piece, hsn, rate])
    x.item = (await one<{ id: string }>(tx, `insert into public.product_variants (organization_id, product_id, sku) values ($1, $2, 'TPAY-1') returning id`, [x.org, p.id])).id
    await tx.query(`select public.set_variant_price($1, 'retail', 450.75)`, [x.item])
    await tx.query(`select public.set_variant_price($1, 'wholesale', 400)`, [x.item])
    x.shop = (await one<{ id: string }>(tx, `insert into public.warehouses (organization_id, code, name, location_type) values ($1, 'SHOP', 'Test shop', 'retail') returning id`, [x.org])).id
    x.godown = (await one<{ id: string }>(tx, `insert into public.warehouses (organization_id, code, name) values ($1, 'GDN', 'Test godown') returning id`, [x.org])).id
    await tx.query('select public.set_staff_locations($1, $2::uuid[])', [U.manager, `{${x.shop},${x.godown}}`])
    await tx.query('select public.receive_pieces($1, $2, 100)', [x.item, x.shop])
    await tx.query('select public.receive_pieces($1, $2, 100)', [x.item, x.godown])
    x.buyer = (await one<{ id: string }>(tx, `insert into public.customers (organization_id, name, business_name, customer_type, state_code, credit_allowed, credit_limit)
                                               values ($1, 'Test buyer', 'Test Traders', 'wholesale', '29', true, 100000) returning id`, [x.org])).id
  })
  // A second organization (fixture) for isolation checks.
  const org2 = (await one<{ id: string }>(db, `insert into public.organizations (name) values ('Other Org') returning id`)).id
  await db.query(`insert into public.profiles (id, organization_id, full_name, role) values ($1, $2, 'Other Owner', 'owner')`, [U.outsider, org2])
  await db.query(`insert into public.business_settings (organization_id) values ($1)`, [org2])
})

afterAll(async () => {
  await db?.close()
})

describe('UPI configuration (owner only)', () => {
  it('stores a valid UPI ID only for the owner and rejects bad formats', async () => {
    expect(await fails(U.owner, `update public.business_settings set upi_vpa = 'not a vpa'`)).toMatch(/check constraint/)
    expect(await fails(U.owner, `update public.business_settings set upi_enabled = true`)).toMatch(/upi_complete/)
    for (const user of [U.manager, U.cashier, U.accountant]) {
      const r = await asUser(user, (tx) => tx.query(`update public.business_settings set upi_vpa = 'someoneelse@upi', upi_enabled = true, upi_payee_name = 'X'`))
      expect(r.affectedRows).toBe(0)
    }
    await asUser(U.owner, (tx) => tx.query(
      `update public.business_settings set upi_vpa = 'merchantname@upi', upi_payee_name = 'Guru Prasad Textiles', upi_enabled = true`))
    // Cashiers can read it (it is printed on every QR) but not change it.
    expect(await call(U.cashier, 'select upi_vpa from public.business_settings')).toEqual({ upi_vpa: 'merchantname@upi' })
  })

  it('refuses QR codes while UPI is disabled', async () => {
    await asUser(U.owner, (tx) => tx.query('update public.business_settings set upi_enabled = false'))
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    expect(await fails(U.cashier, 'select * from public.create_upi_payment_request($1)', [inv])).toMatch(/UPI payments are not set up/)
    await asUser(U.owner, (tx) => tx.query('update public.business_settings set upi_enabled = true'))
    x.disabledInv = inv
  })
})

describe('cash at the POS', () => {
  it('₹500 against ₹450.75 → ₹49.25 change; invoice fully paid; change is not revenue', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    expect(await balance(inv)).toEqual({ outstanding: '450.75', paid: '0.00' })
    const k = key()
    const pay = await call<{ id: string }>(U.cashier, 'select public.record_cash_payment($1, 450.75, 500, $2) as id', [inv, k])
    const row = await one(db, 'select amount::text, cash_tendered::text, change_returned::text, status::text, evidence::text from public.payments where id = $1', [pay.id])
    expect(row).toEqual({ amount: '450.75', cash_tendered: '500.00', change_returned: '49.25', status: 'confirmed', evidence: 'cashier_attested' })
    expect(await balance(inv)).toEqual({ outstanding: '0.00', paid: '450.75' })
    const alloc = await one<{ s: string }>(db, 'select sum(amount)::text as s from public.payment_allocations where invoice_id = $1', [inv])
    expect(alloc.s).toBe('450.75') // only the invoice amount is applied — the ₹49.25 change is not
    // Replaying the same request returns the same payment (no second payment).
    expect((await call<{ id: string }>(U.cashier, 'select public.record_cash_payment($1, 450.75, 500, $2) as id', [inv, k])).id).toBe(pay.id)
    expect((await rows(db, 'select 1 from public.payments where invoice_id = $1', [inv])).length).toBe(1)
    x.cashInv = inv
  })

  it('exact cash, insufficient cash, invalid amounts and over-payment', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 2 }] }) // 901.50
    expect(await fails(U.cashier, 'select public.record_cash_payment($1, 901.50, 900, $2)', [inv, key()])).toMatch(/less than the amount/)
    expect(await fails(U.cashier, 'select public.record_cash_payment($1, 901.505, 1000, $2)', [inv, key()])).toMatch(/2 decimals/)
    expect(await fails(U.cashier, 'select public.record_cash_payment($1, 0, 10, $2)', [inv, key()])).toMatch(/greater than zero/)
    expect(await fails(U.cashier, 'select public.record_cash_payment($1, 1000, 1000, $2)', [inv, key()])).toMatch(/exceeds the balance due \(901.50\)/)
    expect(await fails(U.cashier, `select public.record_payment('cash', 1000, null, $1)`, [inv])).toMatch(/exceeds the balance due/)
    const pay = await call<{ id: string }>(U.cashier, 'select public.record_cash_payment($1, 901.50, 901.50, $2) as id', [inv, key()])
    expect(await one(db, 'select change_returned::text from public.payments where id = $1', [pay.id])).toEqual({ change_returned: '0.00' })
    expect(await balance(inv)).toEqual({ outstanding: '0.00', paid: '901.50' })
  })

  it('allows a part cash payment and keeps the rest outstanding', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    await call(U.cashier, 'select public.record_cash_payment($1, 200, 200, $2) as id', [inv, key()])
    expect(await balance(inv)).toEqual({ outstanding: '250.75', paid: '200.00' })
    x.partInv = inv
  })
})

describe('dynamic UPI QR', () => {
  it('creates a QR for the exact open amount (paise kept) with a unique reference and the same link as the app', async () => {
    const req = await call<Record<string, string>>(U.cashier, 'select * from public.create_upi_payment_request($1)', [x.partInv])
    expect(req.amount).toBe('250.75')
    expect(req.transaction_ref).toMatch(/^GP\d{6}[A-Z0-9]{14}$/)
    const inv = await one<{ invoice_number: string }>(db, 'select invoice_number from public.sales_invoices where id = $1', [x.partInv])
    expect(req.upi_uri).toBe(buildUpiUri({ vpa: 'merchantname@upi', payeeName: 'Guru Prasad Textiles', amountPaise: 25_075, note: `Invoice ${inv.invoice_number}`, transactionRef: req.transaction_ref! }))
    expect(req.upi_uri).toContain('&am=250.75&cu=INR&')
    // Asking again returns the same attempt (no duplicate); refreshing supersedes it with a new reference.
    const again = await call<Record<string, string>>(U.cashier, 'select * from public.create_upi_payment_request($1)', [x.partInv])
    expect(again.id).toBe(req.id)
    const fresh = await call<Record<string, string>>(U.cashier, 'select * from public.create_upi_payment_request($1, true)', [x.partInv])
    expect(fresh.id).not.toBe(req.id)
    expect(fresh.transaction_ref).not.toBe(req.transaction_ref)
    const states = await rows<{ status: string }>(db, 'select status from public.payment_requests where invoice_id = $1 order by created_at', [x.partInv])
    expect(states.map((s) => s.status)).toEqual(['superseded', 'active'])
    expect(await fails(U.cashier, 'select public.record_upi_payment($1)', [req.id])).toMatch(/no longer active/)
    x.req = fresh.id!
  })

  it('keeps "customer says paid" PENDING — the invoice is not paid until a UTR is verified', async () => {
    const payId = (await call<{ id: string }>(U.cashier, 'select public.record_upi_payment($1) as id', [x.req])).id
    expect((await call<{ id: string }>(U.cashier, 'select public.record_upi_payment($1) as id', [x.req])).id).toBe(payId) // idempotent
    expect(await one(db, 'select status::text, amount::text from public.payments where id = $1', [payId])).toEqual({ status: 'pending_verification', amount: '250.75' })
    expect(await balance(x.partInv!)).toEqual({ outstanding: '250.75', paid: '200.00' }) // pending does not count
    // Nothing more can be requested or paid in cash while it is pending.
    expect(await fails(U.cashier, 'select * from public.create_upi_payment_request($1)', [x.partInv])).toMatch(/Nothing is due/)
    expect(await fails(U.cashier, 'select public.record_cash_payment($1, 1, 1, $2)', [x.partInv, key()])).toMatch(/exceeds the balance due \(0.00\)/)
    // Only payments.verify roles can confirm, and only with a proper UTR.
    expect(await fails(U.cashier, `select public.verify_payment($1, 'bank_statement', '123456789012')`, [payId])).toMatch(/payments.verify/)
    expect(await fails(U.accountant, `select public.verify_payment($1, 'bank_statement', 'screenshot')`, [payId])).toMatch(/UTR/)
    await asUser(U.accountant, (tx) => tx.query(`select public.verify_payment($1, 'bank_statement', '412345678901')`, [payId]))
    expect(await balance(x.partInv!)).toEqual({ outstanding: '0.00', paid: '450.75' })
    expect(await one(db, 'select verified_by, reference from public.payments where id = $1', [payId])).toEqual({ verified_by: U.accountant, reference: '412345678901' })
  })

  it('never accepts the same UTR twice', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    const req = await call<{ id: string }>(U.cashier, 'select * from public.create_upi_payment_request($1)', [inv])
    expect(await fails(U.cashier, `select public.record_upi_payment($1, '412345678901')`, [req.id])).toMatch(/already recorded/)
    const payId = (await call<{ id: string }>(U.cashier, 'select public.record_upi_payment($1) as id', [req.id])).id
    expect(await fails(U.owner, `select public.verify_payment($1, 'bank_statement', '412345678901')`, [payId])).toMatch(/already recorded/)
    await asUser(U.owner, (tx) => tx.query(`select public.reject_payment($1, 'Not received in the bank statement')`, [payId]))
    expect(await balance(inv)).toEqual({ outstanding: '450.75', paid: '0.00' }) // rejected → still due
    // After a rejection a new QR can be generated for the full amount.
    expect((await call<{ amount: string }>(U.cashier, 'select amount::text from public.create_upi_payment_request($1)', [inv])).amount).toBe('450.75')
  })

  it('confirms gateway payments only via the service role, amount-checked, idempotent, unique transaction id', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    const req = await call<{ id: string }>(U.cashier, 'select * from public.create_upi_payment_request($1)', [inv])
    const payId = (await call<{ id: string }>(U.cashier, 'select public.record_upi_payment($1) as id', [req.id])).id
    expect(await fails(U.owner, `select public.confirm_gateway_payment($1, 'GW-TXN-0001', 450.75, '{}'::jsonb)`, [payId])).toMatch(/permission denied|payment webhook/)
    const svc = (sql: string, params: unknown[]) => as(db, 'service_role', null, (tx) => tx.query(sql, params))
    await expect(svc(`select public.confirm_gateway_payment($1, 'GW-TXN-0001', 450.00, '{}'::jsonb)`, [payId])).rejects.toThrow(/does not match/)
    await svc(`select public.confirm_gateway_payment($1, 'GW-TXN-0001', 450.75, '{}'::jsonb)`, [payId])
    await svc(`select public.confirm_gateway_payment($1, 'GW-TXN-0001', 450.75, '{}'::jsonb)`, [payId]) // repeated webhook: no-op
    expect(await balance(inv)).toEqual({ outstanding: '0.00', paid: '450.75' })
    // The same gateway transaction id cannot confirm a second payment.
    const inv2 = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    const req2 = await call<{ id: string }>(U.cashier, 'select * from public.create_upi_payment_request($1)', [inv2])
    const pay2 = (await call<{ id: string }>(U.cashier, 'select public.record_upi_payment($1) as id', [req2.id])).id
    await expect(svc(`select public.confirm_gateway_payment($1, 'GW-TXN-0001', 450.75, '{}'::jsonb)`, [pay2])).rejects.toThrow(/duplicate key|unique/)
    expect(await balance(inv2)).toEqual({ outstanding: '450.75', paid: '0.00' })
  })

  it('rejects a verification that would exceed the balance due', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    const req = await call<{ id: string }>(U.cashier, 'select * from public.create_upi_payment_request($1)', [inv])
    const upi = (await call<{ id: string }>(U.cashier, 'select public.record_upi_payment($1) as id', [req.id])).id
    // Fixture: a cash payment slips in through the old customer-level path is impossible (capped), so simulate a
    // stale pending payment by confirming cash directly as the owner after reducing the pending amount check:
    await db.query(`update public.payments set status = 'rejected', rejection_reason = 'fixture', verified_at = now() where id = $1`, [upi])
    await call(U.cashier, 'select public.record_cash_payment($1, 450.75, 500, $2) as id', [inv, key()])
    await db.query(`update public.payments set status = 'pending_verification', rejection_reason = null, verified_at = null where id = $1`, [upi])
    expect(await fails(U.accountant, `select public.verify_payment($1, 'bank_statement', '512345678901')`, [upi])).toMatch(/more than the balance due/)
    expect(await balance(inv)).toEqual({ outstanding: '0.00', paid: '450.75' })
  })
})

describe('exact paise billing (owner decision, migration 0018)', () => {
  const AMOUNTS = ['450.00', '450.50', '450.75', '1250.25', '10999.99']
  const items: Record<string, string> = {}

  beforeAll(async () => {
    await asUser(U.owner, async (tx) => {
      const rate = (await one<{ id: string }>(tx, `select id from public.tax_rates where name = 'TEST 5'`)).id
      const hsn = (await one<{ id: string }>(tx, `select id from public.hsn_codes where code = '9999'`)).id
      const cat = (await one<{ id: string }>(tx, `select id from public.product_categories where name = 'Dhotis'`)).id
      const piece = (await one<{ id: string }>(tx, `select id from public.units where code = 'piece'`)).id
      for (const amount of AMOUNTS) {
        const code = `TPAISE-${amount.replace('.', '-')}`
        const p = await one<{ id: string }>(tx, `insert into public.products (organization_id, category_id, code, name, unit_id, hsn_code_id, tax_rate_id)
                                                 values ($1, $2, $3, $3, $4, $5, $6) returning id`, [x.org, cat, code, piece, hsn, rate])
        const v = (await one<{ id: string }>(tx, `insert into public.product_variants (organization_id, product_id, sku) values ($1, $2, $3) returning id`, [x.org, p.id, code])).id
        await tx.query(`select public.set_variant_price($1, 'retail', $2::numeric)`, [v, amount])
        await tx.query(`select public.set_variant_price($1, 'wholesale', $2::numeric)`, [v, amount])
        await tx.query('select public.receive_pieces($1, $2, 10)', [v, x.shop])
        await tx.query('select public.receive_pieces($1, $2, 10)', [v, x.godown])
        items[amount] = v
      }
    })
  })

  it('has round-off OFF by default for a new business', async () => {
    expect(await one(db, 'select round_off_invoice_total from public.business_settings where organization_id = $1', [x.org])).toEqual({ round_off_invoice_total: false })
  })

  it.each(AMOUNTS)('retail (GST-inclusive) ₹%s: invoice, UPI QR, cash change, receipt amounts and balance keep exact paise', async (amount) => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: items[amount], warehouse_id: x.shop, quantity: 1 }] })
    const h = await one<Record<string, string>>(db, `select grand_total::text, round_off::text, taxable_amount::text, cgst_amount::text, sgst_amount::text from public.sales_invoices where id = $1`, [inv])
    expect(h.grand_total).toBe(Number(amount).toFixed(2)) // never rounded to whole rupees
    expect(h.round_off).toBe('0.00')
    expect(rupeesToPaise(h.taxable_amount!) + rupeesToPaise(h.cgst_amount!) + rupeesToPaise(h.sgst_amount!)).toBe(rupeesToPaise(amount))
    // Same numbers as the POS (TypeScript) calculation with round-off off.
    const ts = computeInvoice({ lines: [{ key: '1', description: '', hsnCode: '9999', uom: 'piece', quantityMilli: toMilli(1), unitPricePaise: rupeesToPaise(amount), listPricePaise: rupeesToPaise(amount), priceSource: 'retail', gstRateBp: percentToBp(5) }], supplyType: 'intra_state', pricesIncludeTax: true, roundOffToRupee: false })
    expect(ts.totals.grandTotalPaise).toBe(rupeesToPaise(h.grand_total!))
    expect(ts.totals.taxablePaise).toBe(rupeesToPaise(h.taxable_amount!))
    // UPI QR requests exactly the invoice amount.
    const req = await call<{ amount: string; upi_uri: string; id: string }>(U.cashier, 'select id, amount::text, upi_uri from public.create_upi_payment_request($1)', [inv])
    expect(req.amount).toBe(h.grand_total)
    expect(req.upi_uri).toContain(`&am=${h.grand_total}&`)
    await asUser(U.cashier, (tx) => tx.query('select public.cancel_upi_payment_request($1)', [req.id]))
    // Cash: change in exact paise; only the invoice amount is applied.
    const tendered = rupeesToPaise(amount) <= 50_000 ? '500.00' : rupeesToPaise(amount) <= 200_000 ? '2000.00' : '11000.00'
    const pay = await call<{ id: string }>(U.cashier, 'select public.record_cash_payment($1, $2::numeric, $3::numeric, $4) as id', [inv, h.grand_total, tendered, key()])
    const row = await one<Record<string, string>>(db, 'select amount::text, cash_tendered::text, change_returned::text from public.payments where id = $1', [pay.id])
    expect(row).toEqual({ amount: h.grand_total, cash_tendered: tendered, change_returned: ((rupeesToPaise(tendered) - rupeesToPaise(amount)) / 100).toFixed(2) })
    expect(await balance(inv)).toEqual({ outstanding: '0.00', paid: h.grand_total })
  })

  it('₹450.75 → QR 450.75 (never 451.00); ₹500 cash → ₹49.25 change', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: items['450.75'], warehouse_id: x.shop, quantity: 1 }] })
    const req = await call<{ upi_uri: string; amount: string; id: string }>(U.cashier, 'select id, amount::text, upi_uri from public.create_upi_payment_request($1)', [inv])
    expect(req.amount).toBe('450.75')
    expect(req.upi_uri).toContain('&am=450.75&')
    expect(req.upi_uri).not.toContain('451.00')
    await asUser(U.cashier, (tx) => tx.query('select public.cancel_upi_payment_request($1)', [req.id]))
    const pay = await call<{ id: string }>(U.cashier, `select public.record_cash_payment($1, 450.75, 500, $2) as id`, [inv, key()])
    expect(await one(db, 'select change_returned::text from public.payments where id = $1', [pay.id])).toEqual({ change_returned: '49.25' })
  })

  it.each(AMOUNTS)('wholesale (GST-exclusive) ₹%s: GST added per line to the paisa; total, QR and balance agree', async (amount) => {
    const inv = await invoice(U.manager, { channel: 'wholesale', customer_id: x.buyer, client_request_id: key(), lines: [{ variant_id: items[amount], warehouse_id: x.godown, quantity: 1 }] })
    const h = await one<Record<string, string>>(db, `select grand_total::text, round_off::text, taxable_amount::text, cgst_amount::text, sgst_amount::text from public.sales_invoices where id = $1`, [inv])
    const ts = computeInvoice({ lines: [{ key: '1', description: '', hsnCode: '9999', uom: 'piece', quantityMilli: toMilli(1), unitPricePaise: rupeesToPaise(amount), listPricePaise: rupeesToPaise(amount), priceSource: 'wholesale', gstRateBp: percentToBp(5) }], supplyType: 'intra_state', pricesIncludeTax: false, roundOffToRupee: false })
    expect({ taxable: rupeesToPaise(h.taxable_amount!), cgst: rupeesToPaise(h.cgst_amount!), sgst: rupeesToPaise(h.sgst_amount!), grand: rupeesToPaise(h.grand_total!) })
      .toEqual({ taxable: ts.totals.taxablePaise, cgst: ts.totals.cgstPaise, sgst: ts.totals.sgstPaise, grand: ts.totals.grandTotalPaise })
    expect(h.taxable_amount).toBe(Number(amount).toFixed(2))
    expect(h.round_off).toBe('0.00')
    const req = await call<{ amount: string; id: string }>(U.manager, 'select id, amount::text from public.create_upi_payment_request($1)', [inv])
    expect(req.amount).toBe(h.grand_total)
    await asUser(U.manager, (tx) => tx.query('select public.cancel_upi_payment_request($1)', [req.id]))
    expect(await balance(inv)).toEqual({ outstanding: h.grand_total, paid: '0.00' })
  })

  it('an owner who explicitly turns round-off on gets rounding (the setting still works, but is off by default)', async () => {
    await asUser(U.owner, (tx) => tx.query('update public.business_settings set round_off_invoice_total = true'))
    try {
      const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: items['450.75'], warehouse_id: x.shop, quantity: 1 }] })
      expect(await one(db, 'select grand_total::text, round_off::text from public.sales_invoices where id = $1', [inv])).toEqual({ grand_total: '451.00', round_off: '0.25' })
    } finally {
      await asUser(U.owner, (tx) => tx.query('update public.business_settings set round_off_invoice_total = false'))
    }
  })
})

describe('UPI verification: owner and accountant only (migration 0018)', () => {
  // A pending UPI payment and a pending bank-transfer payment on retail invoices.
  const pendingUpi = async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    const req = await call<{ id: string }>(U.cashier, 'select * from public.create_upi_payment_request($1)', [inv])
    const id = (await call<{ id: string }>(U.cashier, 'select public.record_upi_payment($1) as id', [req.id])).id
    return { inv, id }
  }
  let utr = 700_000_000_000
  const nextUtr = () => String(++utr)

  it.each([
    ['manager', U.manager, /only the owner or the accountant can verify UPI/],
    ['cashier', U.cashier, /payments\.verify/],
    ['warehouse staff', U.warehouse, /payments\.verify/],
  ])('%s cannot verify or reject a UPI payment by calling the database directly', async (_role, user, error) => {
    const { inv, id } = await pendingUpi()
    expect(await fails(user, `select public.verify_payment($1, 'bank_statement', $2)`, [id, nextUtr()])).toMatch(error)
    expect(await fails(user, `select public.reject_payment($1, 'not received')`, [id])).toMatch(_role === 'manager' ? /only the owner or the accountant can reject UPI/ : error)
    expect(await one(db, 'select status::text, verified_by from public.payments where id = $1', [id])).toEqual({ status: 'pending_verification', verified_by: null })
    expect(await balance(inv)).toEqual({ outstanding: '450.75', paid: '0.00' })
  })

  it('anonymous users cannot call verification at all', async () => {
    const { id } = await pendingUpi()
    await expect(as(db, 'anon', null, (tx) => tx.query(`select public.verify_payment($1, 'bank_statement', '700000009999')`, [id]))).rejects.toThrow(/permission denied/)
    await expect(as(db, 'anon', null, (tx) => tx.query(`select public.reject_payment($1, 'x')`, [id]))).rejects.toThrow(/permission denied/)
  })

  it.each([['owner', U.owner], ['accountant', U.accountant]])('%s can verify a UPI payment; verifier and time are recorded', async (_role, user) => {
    const { inv, id } = await pendingUpi()
    const ref = nextUtr()
    await asUser(user, (tx) => tx.query(`select public.verify_payment($1, 'bank_statement', $2)`, [id, ref]))
    const row = await one<{ status: string; verified_by: string; reference: string; has_time: boolean }>(db,
      'select status::text, verified_by, reference, verified_at is not null as has_time from public.payments where id = $1', [id])
    expect(row).toEqual({ status: 'confirmed', verified_by: user, reference: ref, has_time: true })
    expect(await balance(inv)).toEqual({ outstanding: '0.00', paid: '450.75' })
    // The same UTR can never back a second payment.
    const second = await pendingUpi()
    expect(await fails(user, `select public.verify_payment($1, 'bank_statement', $2)`, [second.id, ref])).toMatch(/already recorded/)
  })

  it('owner and accountant can reject a UPI payment', async () => {
    for (const user of [U.owner, U.accountant]) {
      const { id } = await pendingUpi()
      await asUser(user, (tx) => tx.query(`select public.reject_payment($1, 'Not in the bank statement')`, [id]))
      expect(await one(db, 'select status::text, verified_by from public.payments where id = $1', [id])).toEqual({ status: 'rejected', verified_by: user })
    }
  })

  it('managers keep their other permissions: they still verify bank transfers and see wholesale finance', async () => {
    const inv = await invoice(U.cashier, { channel: 'retail', client_request_id: key(), lines: [{ variant_id: x.item, warehouse_id: x.shop, quantity: 1 }] })
    const bank = (await call<{ id: string }>(U.cashier, `select public.record_payment('bank_transfer', 450.75, null, $1) as id`, [inv])).id
    await asUser(U.manager, (tx) => tx.query(`select public.verify_payment($1, 'bank_statement', 'NEFT-TEST-0001')`, [bank]))
    expect(await balance(inv)).toEqual({ outstanding: '0.00', paid: '450.75' })
    const perms = (await rows<{ p: string }>(db, `select permission_code as p from public.role_permissions where role = 'manager'`)).map((r) => r.p)
    expect(perms).toEqual(expect.arrayContaining(['payments.verify', 'payments.record', 'finance.view_wholesale', 'sales.wholesale', 'credit.view', 'transfers.approve']))
    expect(perms).not.toContain('payments.verify_upi')
    const upi = (await rows<{ r: string }>(db, `select role::text as r from public.role_permissions where permission_code = 'payments.verify_upi' order by 1`)).map((x) => x.r)
    expect(upi).toEqual(['accountant', 'owner'])
  })
})

describe('wholesale, cashier isolation, anonymous and other organizations', () => {
  it('lets finance roles take UPI/cash on wholesale invoices; cashiers cannot see or pay them', async () => {
    const inv = await invoice(U.manager, { channel: 'wholesale', customer_id: x.buyer, is_credit_sale: true, client_request_id: key(),
      lines: [{ variant_id: x.item, warehouse_id: x.godown, quantity: 3 }] }) // 1200 + 5% = 1260
    expect(await balance(inv)).toEqual({ outstanding: '1260.00', paid: '0.00' })
    await call(U.manager, 'select public.record_cash_payment($1, 260, 300, $2) as id', [inv, key()])
    const req = await call<{ id: string; amount: string }>(U.manager, 'select id, amount::text from public.create_upi_payment_request($1)', [inv])
    expect(req.amount).toBe('1000.00')
    for (const sql of ['select * from public.create_upi_payment_request($1)', 'select public.record_cash_payment($1, 1, 1, \'cashier-probe-0001\')']) {
      expect(await fails(U.cashier, sql, [inv])).toBe('Invoice not found')
    }
    expect(await fails(U.cashier, 'select public.record_upi_payment($1)', [req.id])).toBe('Payment request not found')
    expect(await fails(U.cashier, 'select public.cancel_upi_payment_request($1)', [req.id])).toBe('Payment request not found')
    expect(await asUser(U.cashier, (tx) => rows(tx, 'select * from public.payment_requests where invoice_id = $1', [inv]))).toEqual([])
    expect((await asUser(U.accountant, (tx) => rows(tx, 'select * from public.payment_requests where invoice_id = $1', [inv]))).length).toBe(1)
    // A random id behaves exactly like the wholesale one.
    expect(await fails(U.cashier, 'select * from public.create_upi_payment_request($1)', ['0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'])).toBe('Invoice not found')
  })

  it('denies warehouse staff, anonymous users and other organizations', async () => {
    expect(await fails(U.warehouse, 'select * from public.create_upi_payment_request($1)', [x.cashInv])).toMatch(/payments.record/)
    expect(await fails(U.outsider, 'select * from public.create_upi_payment_request($1)', [x.cashInv])).toMatch(/Invoice not found|UPI payments are not set up/)
    expect(await fails(U.outsider, 'select public.record_cash_payment($1, 1, 1, \'outsider-probe-01\')', [x.cashInv])).toBe('Invoice not found')
    expect(await asUser(U.outsider, (tx) => rows(tx, 'select * from public.payment_requests'))).toEqual([])
    expect(await asUser(U.outsider, (tx) => rows(tx, 'select * from public.payments'))).toEqual([])
    for (const sql of ['select * from public.payment_requests', 'select * from public.payments', 'select upi_vpa from public.business_settings']) {
      await expect(as(db, 'anon', null, (tx) => tx.query(sql))).rejects.toThrow(/permission denied/)
    }
    await expect(as(db, 'anon', null, (tx) => tx.query(`select public.record_cash_payment($1, 1, 1, 'anon-probe-0001')`, [x.cashInv]))).rejects.toThrow(/permission denied/)
    await expect(asUser(U.cashier, (tx) => tx.query('select app.invoice_open_amount($1)', [x.cashInv]))).rejects.toThrow(/permission denied/)
  })

  it('keeps payment requests and payments append-safe from direct writes', async () => {
    expect(await fails(U.owner, `update public.payments set status = 'confirmed'`)).toMatch(/permission denied/)
    expect(await fails(U.owner, `update public.payment_requests set amount = 1`)).toMatch(/permission denied/)
    expect(await fails(U.owner, `insert into public.payment_requests (organization_id, invoice_id, amount, transaction_ref, payee_vpa, payee_name, note, upi_uri)
                                 values ($1, $2, 1, 'GPFAKE00000000', 'a@b', 'x', 'x', 'x')`, [x.org, x.cashInv])).toMatch(/permission denied/)
  })
})
