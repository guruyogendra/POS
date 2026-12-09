/**
 * SAMPLE DATA for the DEVELOPMENT PREVIEW ONLY.
 * Every name is prefixed "Sample"/"Preview". Prices, the tax rate and the HSN
 * code are placeholders to exercise the app — they are NOT real business data,
 * NOT actual prices and NOT statements about GST rates.
 * All writes go through the real SQL functions as the appropriate role.
 */
import type { PGlite } from '@electric-sql/pglite'

export const PREVIEW_USERS = [
  { id: '00000000-0000-4000-8000-0000000000a1', email: 'owner@preview.local', name: 'Preview Owner', role: 'owner' },
  { id: '00000000-0000-4000-8000-0000000000a2', email: 'manager@preview.local', name: 'Preview Manager', role: 'manager' },
  { id: '00000000-0000-4000-8000-0000000000a3', email: 'cashier@preview.local', name: 'Preview Cashier', role: 'cashier' },
  { id: '00000000-0000-4000-8000-0000000000a4', email: 'warehouse@preview.local', name: 'Preview Storekeeper', role: 'warehouse_staff' },
  { id: '00000000-0000-4000-8000-0000000000a5', email: 'accountant@preview.local', name: 'Preview Accountant', role: 'accountant' },
] as const

type Q = { query: PGlite['query'] }

async function asUser<T>(db: PGlite, userId: string, fn: (tx: Q) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true)`, [userId])
    await tx.exec('set local role authenticated')
    return fn(tx as unknown as Q)
  })
}

async function id(tx: Q, sql: string, params: unknown[] = []): Promise<string> {
  const r = await tx.query<{ id: string }>(sql, params)
  return r.rows[0]!.id
}

export async function seedPreviewData(db: PGlite): Promise<void> {
  for (const u of PREVIEW_USERS) await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email])
  const [owner, manager, cashier, warehouse] = PREVIEW_USERS

  await asUser(db, owner.id, async (tx) => {
    await tx.query(`select public.bootstrap_organization('Guru Prasad Textiles — DEVELOPMENT PREVIEW', 'Preview Owner')`)
    for (const u of PREVIEW_USERS.slice(1)) {
      await tx.query('select public.add_staff_member($1, $2, $3)', [u.email, u.name, u.role])
    }
    await tx.query(`update public.business_settings set
        trade_name = 'SAMPLE BUSINESS (development preview)',
        legal_name = 'SAMPLE — not real business details',
        state_code = '29', state_name = 'Sample State',
        invoice_prefix = 'PRV',
        remnant_threshold_meters = 2,
        invoice_terms = 'Development preview — not a valid tax invoice.'`)

    const org = await id(tx, 'select organization_id as id from public.business_settings')
    const tax = await id(tx, `insert into public.tax_rates (organization_id, name, rate) values ($1, 'SAMPLE 5% (preview only — not a GST rate)', 5) returning id`, [org])
    const hsn = await id(tx, `insert into public.hsn_codes (organization_id, code, description, default_tax_rate_id) values ($1, '0000', 'SAMPLE HSN (preview only)', $2) returning id`, [org, tax])
    const counts = [] as string[]
    for (const label of ['Sample count A', 'Sample count B']) {
      counts.push(await id(tx, 'insert into public.fabric_counts (organization_id, label) values ($1, $2) returning id', [org, label]))
    }
    const attr = async (attribute: string, value: string) =>
      id(tx, 'insert into public.attribute_values (organization_id, attribute, value) values ($1, $2, $3) returning id', [org, attribute, value])
    const white = await attr('colour', 'White')
    const blue = await attr('colour', 'Blue')
    const cream = await attr('colour', 'Cream')
    const wide = await attr('width', 'Sample width 58')
    const narrow = await attr('width', 'Sample width 44')
    const plain = await attr('design', 'Plain')
    const checks = await attr('design', 'Checks')
    const standard = await attr('quality', 'Standard')
    await attr('quality', 'Premium')

    const cat = async (name: string) => id(tx, 'select id from public.product_categories where name = $1', [name])
    const unit = async (code: string) => id(tx, 'select id from public.units where code = $1', [code])
    const meter = await unit('meter')
    const piece = await unit('piece')

    const product = (code: string, name: string, category: string, unitId: string, variants: unknown[]) =>
      tx.query('select public.save_product($1::jsonb)', [
        JSON.stringify({ code, name, category_id: category, unit_id: unitId, hsn_code_id: hsn, tax_rate_id: tax, variants }),
      ])
    await product('SMP-COT', 'Sample Cotton Shirting', await cat('Cotton fabrics'), meter, [
      { sku: 'SMP-COT-WHT', fabric_count_id: counts[0], colour_id: white, width_id: wide, design_id: plain, quality_id: standard, retail_price: 250, retail_min_price: 220, wholesale_price: 210, wholesale_min_price: 195 },
      { sku: 'SMP-COT-BLU', fabric_count_id: counts[0], colour_id: blue, width_id: wide, design_id: checks, quality_id: standard, retail_price: 260, retail_min_price: 230, wholesale_price: 220, wholesale_min_price: 200 },
    ])
    await product('SMP-LIN', 'Sample Linen Suiting', await cat('Linen fabrics'), meter, [
      { sku: 'SMP-LIN-CRM', fabric_count_id: counts[1], colour_id: cream, width_id: narrow, retail_price: 900, retail_min_price: 820, wholesale_price: 780, wholesale_min_price: 740 },
    ])
    await product('SMP-SLK', 'Sample Silk Fabric', await cat('Silk products'), meter, [
      { sku: 'SMP-SLK-CRM', colour_id: cream, retail_price: 1500, wholesale_price: 1300 },
    ])
    await product('SMP-TWL', 'Sample Handloom Towel', await cat('Towels'), piece, [
      { sku: 'SMP-TWL-WHT', colour_id: white, retail_price: 180, wholesale_price: 150 },
    ])
    await product('SMP-DHT', 'Sample Dhoti', await cat('Dhotis'), piece, [
      { sku: 'SMP-DHT-WHT', colour_id: white, retail_price: 450, retail_min_price: 400, wholesale_price: 380 },
    ])

    // MAIN = retail shop (retail POS stock); GODOWN = wholesale warehouse.
    await tx.query(`insert into public.warehouses (organization_id, code, name, address, location_type) values
      ($1, 'MAIN', 'Sample Retail Shop', 'Preview only', 'retail'), ($1, 'GODOWN', 'Sample Godown', 'Preview only', 'warehouse')`, [org])
    const locations = (await tx.query<{ id: string }>(`select id from public.warehouses order by code`)).rows.map((r) => r.id)
    for (const u of PREVIEW_USERS.filter((x) => x.role === 'manager' || x.role === 'warehouse_staff')) {
      await tx.query('select public.set_staff_locations($1, $2::uuid[])', [u.id, `{${locations.join(',')}}`])
    }
    await tx.query(`insert into public.customers (organization_id, name, customer_type, phone, state_code) values ($1, 'Sample Retail Customer', 'retail', '9000000001', '29')`, [org])
    await tx.query(`insert into public.customers (organization_id, name, business_name, customer_type, phone, state_code, credit_allowed, credit_limit)
                    values ($1, 'Sample Wholesale Buyer', 'Sample Traders (preview)', 'wholesale', '9000000002', '29', true, 200000)`, [org])
    await tx.query(`insert into public.customers (organization_id, name, customer_type, state_code, credit_allowed)
                    values ($1, 'Sample Out-of-State Buyer', 'wholesale', '33', true)`, [org])
    await tx.query(`insert into public.suppliers (organization_id, name, phone, state_code) values ($1, 'Sample Mill Supplier', '9000000009', '29')`, [org])
  })

  await asUser(db, warehouse.id, async (tx) => {
    const wh = await id(tx, `select id from public.warehouses where code = 'MAIN'`)
    const godown = await id(tx, `select id from public.warehouses where code = 'GODOWN'`)
    const variant = (sku: string) => id(tx, 'select id from public.product_variants where sku = $1', [sku])
    for (const [sku, lengths, w] of [
      ['SMP-COT-WHT', [100, 60], wh],
      ['SMP-COT-BLU', [80], wh],
      ['SMP-LIN-CRM', [50, 1.5], wh],
      ['SMP-SLK-CRM', [40], godown],
      ['SMP-COT-WHT', [120], godown],
    ] as const) {
      for (const len of lengths) await tx.query('select public.receive_roll($1, $2, $3)', [await variant(sku), w, len])
    }
    await tx.query('select public.receive_pieces($1, $2, 50)', [await variant('SMP-TWL-WHT'), wh])
    await tx.query('select public.receive_pieces($1, $2, 30)', [await variant('SMP-DHT-WHT'), wh])
    await tx.query('select public.receive_pieces($1, $2, 200)', [await variant('SMP-TWL-WHT'), godown])
  })

  // Wholesale credit sale from the warehouse (manager), with a pending UPI receipt.
  await asUser(db, manager.id, async (tx) => {
    const godown = await id(tx, `select id from public.warehouses where code = 'GODOWN'`)
    const buyer = await id(tx, `select id from public.customers where name = 'Sample Wholesale Buyer'`)
    const cotton = await id(tx, `select id from public.product_variants where sku = 'SMP-COT-WHT'`)
    const roll = await id(tx, `select id from public.rolls where variant_id = $1 and warehouse_id = $2 order by original_length desc limit 1`, [cotton, godown])
    const towel = await id(tx, `select id from public.product_variants where sku = 'SMP-TWL-WHT'`)
    const invoice = await id(tx, 'select public.create_sales_invoice($1::jsonb) as id', [
      JSON.stringify({
        channel: 'wholesale',
        customer_id: buyer,
        is_credit_sale: true,
        lines: [
          { variant_id: cotton, warehouse_id: godown, roll_id: roll, quantity: 20 },
          { variant_id: towel, warehouse_id: godown, quantity: 10 },
        ],
      }),
    ])
    await tx.query(`select public.record_payment('upi', 1000, $1, $2, 'PREVIEW-UPI-REF')`, [buyer, invoice])
  })

  // Retail cash sale from the shop (cashier).
  await asUser(db, cashier.id, async (tx) => {
    const shop = await id(tx, `select id from public.warehouses where code = 'MAIN'`)
    const cotton = await id(tx, `select id from public.product_variants where sku = 'SMP-COT-WHT'`)
    const roll = await id(tx, `select id from public.rolls where variant_id = $1 and warehouse_id = $2 order by original_length desc limit 1`, [cotton, shop])
    await tx.query('select public.create_sales_invoice($1::jsonb)', [
      JSON.stringify({ channel: 'retail', lines: [{ variant_id: cotton, warehouse_id: shop, roll_id: roll, quantity: 12 }] }),
    ])
  })
}
