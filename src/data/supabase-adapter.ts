import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/types/database.types'

import type { AuthPort, SessionUser } from './auth-port'
import type { DbPort, Filter, SelectOptions } from './db-port'
import { AppError, toAppError } from './errors'

type Client = SupabaseClient<Database>

// The query builder is heavily generic; the port is typed at its boundary, so
// we use a loose builder type internally.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LooseBuilder = any

function applyFilter(builder: LooseBuilder, f: Filter<unknown>): LooseBuilder {
  switch (f.op) {
    case 'in':
      return builder.in(f.col, f.value as unknown[])
    case 'is':
      return builder.is(f.col, f.value)
    default:
      return builder[f.op](f.col, f.value)
  }
}

function orClause(filters: Filter<unknown>[]): string {
  return filters
    .map((f) => {
      const value = Array.isArray(f.value) ? `(${f.value.join(',')})` : String(f.value)
      return `${f.col}.${f.op}.${value}`
    })
    .join(',')
}

export function createSupabaseDbPort(client: Client): DbPort {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const loose = client as any
  return {
    async select(relation, options = {}) {
      let builder: LooseBuilder = loose.from(relation).select('*')
      for (const f of (options as SelectOptions<unknown>).filters ?? []) builder = applyFilter(builder, f)
      const anyOf = (options as SelectOptions<unknown>).anyOf
      if (anyOf?.length) builder = builder.or(orClause(anyOf))
      for (const o of options.order ?? []) builder = builder.order(o.col, { ascending: o.ascending ?? true })
      if (options.limit) builder = builder.limit(options.limit)
      const { data, error } = await builder
      if (error) throw toAppError(error)
      return data
    },
    async insert(table, row) {
      const { data, error } = await loose.from(table).insert(row).select('*').single()
      if (error) throw toAppError(error)
      return data
    },
    async update(table, patch, match) {
      let builder: LooseBuilder = loose.from(table).update(patch)
      for (const [col, value] of Object.entries(match)) builder = builder.eq(col, value)
      const { data, error } = await builder.select('*')
      if (error) throw toAppError(error)
      return data
    },
    async delete(table, match) {
      let builder: LooseBuilder = loose.from(table).delete()
      for (const [col, value] of Object.entries(match)) builder = builder.eq(col, value)
      const { data, error } = await builder.select('*')
      if (error) throw toAppError(error)
      return data
    },
    async rpc(fn, ...args) {
      const { data, error } = await loose.rpc(fn, args[0] ?? {})
      if (error) throw toAppError(error)
      return data
    },
  }
}

export function createSupabaseAuthPort(client: Client): AuthPort {
  const toUser = (u: { id: string; email?: string | null } | null | undefined): SessionUser | null =>
    u ? { userId: u.id, email: u.email ?? null } : null
  return {
    kind: 'supabase',
    async getSession() {
      const { data, error } = await client.auth.getSession()
      if (error) throw toAppError(error)
      return toUser(data.session?.user)
    },
    onChange(callback) {
      const { data } = client.auth.onAuthStateChange((_event, session) => callback(toUser(session?.user)))
      return () => data.subscription.unsubscribe()
    },
    async signInWithPassword(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw new AppError(error.message, error.code ?? null)
    },
    async signOut() {
      const { error } = await client.auth.signOut()
      if (error) throw toAppError(error)
    },
  }
}
