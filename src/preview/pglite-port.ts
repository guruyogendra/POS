/**
 * DEVELOPMENT PREVIEW ONLY. Implements DbPort on PGlite (PostgreSQL in
 * WebAssembly) running the project's real migrations in the browser.
 * Every call runs as the Postgres role `authenticated` with the preview
 * user's id in the JWT claim, so the real RLS policies and permission checks
 * apply. Never imported by production builds (see src/main.tsx).
 */
import type { PGlite, Transaction } from '@electric-sql/pglite'

import type { DbPort, Filter, SelectOptions } from '@/data/db-port'
import { toAppError } from '@/data/errors'

const IDENT = /^[a-z_][a-z0-9_]*$/

function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`Invalid identifier: ${name}`)
  return `"${name}"`
}

/** Converts JS values to parameters PGlite can bind for our column/argument types. */
function toParam(value: unknown): unknown {
  if (value === undefined) return null
  if (Array.isArray(value)) {
    if (value.every((v) => v === null || ['string', 'number', 'boolean'].includes(typeof v))) {
      // Postgres array literal for uuid[] / text[] arguments
      return `{${value.map((v) => (v === null ? 'NULL' : `"${String(v).replace(/(["\\])/g, '\\$1')}"`)).join(',')}}`
    }
    return JSON.stringify(value)
  }
  if (value !== null && typeof value === 'object') return JSON.stringify(value)
  return value
}

/** Postgres text timestamps → ISO 8601 like PostgREST returns. */
function normaliseTimestamp(v: string): string {
  return v.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')
}

export const PREVIEW_PARSERS = {
  20: (v: string) => Number(v), // int8
  1700: (v: string) => Number(v), // numeric
  1082: (v: string) => v, // date → 'YYYY-MM-DD'
  1114: normaliseTimestamp, // timestamp
  1184: normaliseTimestamp, // timestamptz
}

type FnShape = 'scalar' | 'scalars' | 'row' | 'rows' | 'void'

export function createPglitePort(db: PGlite, currentUserId: () => string | null): DbPort {
  let shapes: Map<string, FnShape> | null = null

  async function loadShapes(): Promise<Map<string, FnShape>> {
    if (shapes) return shapes
    const result = await db.query<{ name: string; retset: boolean; is_composite: boolean; has_out: boolean; is_void: boolean }>(`
      select p.proname as name, p.proretset as retset, t.typtype = 'c' as is_composite,
             coalesce('t' = any (p.proargmodes::text[]) or 'o' = any (p.proargmodes::text[]), false) as has_out,
             t.typname = 'void' as is_void
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type t on t.oid = p.prorettype
       where n.nspname = 'public'`)
    shapes = new Map(
      result.rows.map((r) => [
        r.name,
        r.is_void ? 'void' : r.has_out ? 'rows' : r.is_composite ? (r.retset ? 'rows' : 'row') : r.retset ? 'scalars' : 'scalar',
      ]),
    )
    return shapes
  }

  async function asUser<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    try {
      return await db.transaction(async (tx) => {
        const uid = currentUserId()
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true)`, [
          uid ?? '',
        ])
        await tx.exec(uid ? 'set local role authenticated' : 'set local role anon')
        return fn(tx)
      })
    } catch (error) {
      throw toAppError(error)
    }
  }

  function whereClause(filters: Filter<unknown>[], anyOf: Filter<unknown>[] | undefined, params: unknown[]): string {
    const cond = (f: Filter<unknown>): string => {
      const col = ident(f.col)
      switch (f.op) {
        case 'is':
          return `${col} is null`
        case 'in': {
          const values = f.value as unknown[]
          if (values.length === 0) return 'false'
          return `${col} in (${values.map((v) => `$${params.push(toParam(v))}`).join(', ')})`
        }
        case 'ilike':
          return `${col}::text ilike $${params.push(f.value)}`
        default: {
          const ops = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const
          return `${col} ${ops[f.op]} $${params.push(toParam(f.value))}`
        }
      }
    }
    const parts = filters.map(cond)
    if (anyOf?.length) parts.push(`(${anyOf.map(cond).join(' or ')})`)
    return parts.length ? ` where ${parts.join(' and ')}` : ''
  }

  return {
    async select(relation, options = {}) {
      const opts = options as SelectOptions<unknown>
      const params: unknown[] = []
      let sql = `select * from public.${ident(relation)}${whereClause(opts.filters ?? [], opts.anyOf, params)}`
      if (opts.order?.length) sql += ` order by ${opts.order.map((o) => `${ident(o.col)} ${o.ascending === false ? 'desc' : 'asc'}`).join(', ')}`
      if (opts.limit) sql += ` limit ${Math.floor(opts.limit)}`
      return asUser(async (tx) => (await tx.query(sql, params)).rows as never)
    },
    async insert(table, row) {
      const entries = Object.entries(row as Record<string, unknown>).filter(([, v]) => v !== undefined)
      const params = entries.map(([, v]) => toParam(v))
      const sql = `insert into public.${ident(table)} (${entries.map(([k]) => ident(k)).join(', ')})
                   values (${entries.map((_, i) => `$${i + 1}`).join(', ')}) returning *`
      return asUser(async (tx) => (await tx.query(sql, params)).rows[0] as never)
    },
    async update(table, patch, match) {
      const sets = Object.entries(patch as Record<string, unknown>).filter(([, v]) => v !== undefined)
      const params: unknown[] = sets.map(([, v]) => toParam(v))
      const where = Object.entries(match as Record<string, string>).map(([k, v]) => `${ident(k)} = $${params.push(v)}`)
      const sql = `update public.${ident(table)} set ${sets.map(([k], i) => `${ident(k)} = $${i + 1}`).join(', ')}
                   where ${where.join(' and ')} returning *`
      return asUser(async (tx) => (await tx.query(sql, params)).rows as never)
    },
    async delete(table, match) {
      const params: unknown[] = []
      const where = Object.entries(match as Record<string, string>).map(([k, v]) => `${ident(k)} = $${params.push(v)}`)
      if (where.length === 0) throw new Error('delete requires a match')
      const sql = `delete from public.${ident(table)} where ${where.join(' and ')} returning *`
      return asUser(async (tx) => (await tx.query(sql, params)).rows as never)
    },
    async rpc(fn, ...args) {
      const shape = (await loadShapes()).get(fn)
      if (!shape) throw toAppError({ message: `Unknown function ${fn}`, code: '42883' })
      const entries = Object.entries((args[0] ?? {}) as Record<string, unknown>).filter(([, v]) => v !== undefined)
      const params = entries.map(([, v]) => toParam(v))
      const call = `public.${ident(fn)}(${entries.map(([k], i) => `${ident(k)} => $${i + 1}`).join(', ')})`
      return asUser(async (tx) => {
        if (shape === 'void') {
          await tx.query(`select ${call}`, params)
          return undefined as never
        }
        if (shape === 'scalar' || shape === 'scalars') {
          const rows = (await tx.query<{ v: unknown }>(`select ${call} as v`, params)).rows
          return (shape === 'scalar' ? rows[0]?.v : rows.map((r) => r.v)) as never
        }
        const rows = (await tx.query(`select * from ${call}`, params)).rows
        return (shape === 'row' ? rows[0] : rows) as never
      })
    },
  }
}
