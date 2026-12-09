// Live RLS / location-isolation check against the hosted Supabase DEVELOPMENT project.
//
// READ-ONLY: signs in with real test accounts and performs SELECTs and read-only
// RPCs only. It never inserts, updates or deletes business data.
//
// Configuration (never commit): .env.local (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY)
// and .env.test.local with any of:
//   TEST_OWNER_EMAIL / TEST_OWNER_PASSWORD
//   TEST_CASHIER_EMAIL / TEST_CASHIER_PASSWORD
//   TEST_WAREHOUSE_EMAIL / TEST_WAREHOUSE_PASSWORD
//   TEST_MANAGER_EMAIL / TEST_MANAGER_PASSWORD
// Roles whose credentials are missing are reported as SKIPPED (not passed).
//
// Run: npm run test:supabase-rls
import { existsSync, readFileSync } from 'node:fs'

function loadEnv(file) {
  if (!existsSync(file)) return {}
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
  )
}

const env = { ...loadEnv('.env.local'), ...loadEnv('.env.test.local'), ...process.env }
const URL = env.VITE_SUPABASE_URL
const KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!URL || !KEY) {
  console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (.env.local)')
  process.exit(2)
}

const results = []
const record = (status, name, detail = '') => {
  results.push({ status, name, detail })
  console.log(`${status.padEnd(7)} ${name}${detail ? ` — ${detail}` : ''}`)
}

async function rest(path, token, init = {}) {
  const res = await fetch(`${URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${token ?? KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  const text = await res.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  return { status: res.status, body }
}

async function signIn(email, password) {
  const res = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(body.error_description || body.msg || `sign-in failed (${res.status})`)
  return body.access_token
}

const STOCK_TABLES = ['piece_stock', 'rolls', 'stock_movements']

// --- anonymous -------------------------------------------------------------
for (const t of ['organizations', 'warehouses', ...STOCK_TABLES, 'stock_transfers', 'variant_costs']) {
  const r = await rest(`${t}?select=*&limit=1`)
  const denied = r.status === 401 || r.status === 403 || (Array.isArray(r.body) && r.body.length === 0)
  record(denied ? 'PASS' : 'FAIL', `anon cannot read ${t}`, `HTTP ${r.status}`)
}

// --- per role --------------------------------------------------------------
async function locationsOf(token) {
  const r = await rest('rpc/my_locations', token, { method: 'POST', body: '{}' })
  if (r.status !== 200) throw new Error(`my_locations failed: ${JSON.stringify(r.body)}`)
  return r.body
}

async function checkRole(role, emailKey, passKey, expectation) {
  const email = env[emailKey]
  const password = env[passKey]
  if (!email || !password) {
    record('SKIPPED', `${role}: no test credentials (${emailKey})`)
    return
  }
  let token
  try {
    token = await signIn(email, password)
  } catch (e) {
    record('FAIL', `${role}: sign-in`, e.message)
    return
  }
  const locs = await locationsOf(token)
  const allowed = new Set(locs.map((l) => l.id))
  record(expectation.locations(locs) ? 'PASS' : 'FAIL', `${role}: accessible locations`, locs.map((l) => `${l.code}(${l.location_type})`).join(', ') || 'none')
  for (const t of STOCK_TABLES) {
    const r = await rest(`${t}?select=warehouse_id&limit=1000`, token)
    if (r.status !== 200) {
      record('FAIL', `${role}: read ${t}`, `HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`)
      continue
    }
    const leaked = r.body.filter((row) => !allowed.has(row.warehouse_id))
    record(leaked.length === 0 ? 'PASS' : 'FAIL', `${role}: ${t} limited to accessible locations`, `${r.body.length} row(s) visible, ${leaked.length} outside`)
  }
  const wh = await rest('warehouses?select=id,location_type', token)
  if (Array.isArray(wh.body) && expectation.warehouseRows) {
    record(expectation.warehouseRows(wh.body) ? 'PASS' : 'FAIL', `${role}: warehouse records visible`, wh.body.map((w) => w.location_type).join(', ') || 'none')
  }
}

await checkRole('owner', 'TEST_OWNER_EMAIL', 'TEST_OWNER_PASSWORD', {
  locations: () => true,
})
await checkRole('cashier', 'TEST_CASHIER_EMAIL', 'TEST_CASHIER_PASSWORD', {
  locations: (locs) => locs.every((l) => l.location_type === 'retail'),
  warehouseRows: (rows) => rows.every((w) => w.location_type === 'retail'),
})
await checkRole('warehouse staff', 'TEST_WAREHOUSE_EMAIL', 'TEST_WAREHOUSE_PASSWORD', {
  locations: () => true,
})
await checkRole('manager', 'TEST_MANAGER_EMAIL', 'TEST_MANAGER_PASSWORD', {
  locations: () => true,
})

const failed = results.filter((r) => r.status === 'FAIL').length
const skipped = results.filter((r) => r.status === 'SKIPPED').length
console.log(`\n${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped (hosted Supabase, read-only)`)
process.exit(failed ? 1 : 0)
