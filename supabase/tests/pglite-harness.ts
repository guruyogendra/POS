/**
 * Test harness that applies the real migrations to PGlite (PostgreSQL in
 * WebAssembly) with a small Supabase shim. Results prove the SQL is valid and
 * the logic/RLS behaves as designed on PostgreSQL — they do NOT prove behaviour
 * on a hosted Supabase project (different Postgres version, real auth, pooler).
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { PGlite, type Transaction } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'

const ROOT = path.resolve(import.meta.dirname, '..')

export function migrationFiles(): string[] {
  const dir = path.join(ROOT, 'migrations')
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => path.join(dir, f))
}

export async function createTestDatabase(): Promise<PGlite> {
  const db = new PGlite({ extensions: { pg_trgm } })
  await db.exec(readFileSync(path.join(ROOT, 'tests', 'supabase-shim.sql'), 'utf8'))
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(file, 'utf8'))
    } catch (error) {
      throw new Error(`Migration failed: ${path.basename(file)}\n${(error as Error).message}`, { cause: error })
    }
  }
  return db
}

export async function createAuthUser(db: PGlite, id: string, email: string): Promise<void> {
  await db.query('insert into auth.users (id, email) values ($1, $2)', [id, email])
}

type Role = 'authenticated' | 'anon' | 'service_role'

/** Runs `fn` inside a transaction as a Supabase API role with the given JWT subject. */
export async function as<T>(
  db: PGlite,
  role: Role,
  userId: string | null,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', $2, true)`, [
      userId ?? '',
      role,
    ])
    await tx.exec(`set local role ${role}`)
    return fn(tx)
  })
}

export async function rows<T>(tx: Transaction | PGlite, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await tx.query<T>(sql, params)).rows
}

export async function one<T>(tx: Transaction | PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const result = await rows<T>(tx, sql, params)
  if (result.length !== 1) throw new Error(`Expected 1 row, got ${result.length}: ${sql}`)
  return result[0]!
}
