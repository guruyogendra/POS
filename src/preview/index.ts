/**
 * DEVELOPMENT PREVIEW ONLY — loaded exclusively when `npm run dev` runs with
 * VITE_DEV_PREVIEW=true (see src/main.tsx). Production builds never include it.
 *
 * Runs the real Supabase migrations in PGlite (in-browser PostgreSQL) and seeds
 * clearly labelled SAMPLE data. Nothing here represents real business records,
 * prices or GST rates, and no real authentication happens: you pick a preview
 * user to see the app as that role (RLS still applies inside the database).
 */
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'

import type { AuthPort, SessionUser } from '@/data/auth-port'
import { createErpApi } from '@/data/erp-api'

import shimSql from '../../supabase/tests/supabase-shim.sql?raw'
import { createPglitePort, PREVIEW_PARSERS } from './pglite-port'
import { PREVIEW_USERS, seedPreviewData } from './seed'

const migrations = import.meta.glob('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

const SESSION_KEY = 'gp-erp-preview-user'
const RESET_KEY = 'gp-erp-preview-generation'

function hash(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export function resetPreviewData(): void {
  localStorage.setItem(RESET_KEY, String(Number(localStorage.getItem(RESET_KEY) ?? '0') + 1))
  sessionStorage.removeItem(SESSION_KEY)
  window.location.reload()
}

function createPreviewAuth(): AuthPort & { currentUserId: () => string | null } {
  const listeners = new Set<(u: SessionUser | null) => void>()
  const read = (): SessionUser | null => {
    const raw = sessionStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as SessionUser) : null
  }
  const emit = () => listeners.forEach((l) => l(read()))
  return {
    kind: 'preview',
    currentUserId: () => read()?.userId ?? null,
    async getSession() {
      return read()
    },
    onChange(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
    async signInWithPassword(email) {
      const user = PREVIEW_USERS.find((u) => u.email === email.trim().toLowerCase())
      if (!user) throw new Error('Unknown preview user')
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({ userId: user.id, email: user.email }))
      emit()
    },
    async signOut() {
      sessionStorage.removeItem(SESSION_KEY)
      emit()
    },
  }
}

export async function createPreviewApi() {
  const files = Object.keys(migrations).sort()
  const schemaHash = hash(shimSql + files.map((f) => migrations[f]).join('\n'))
  const generation = localStorage.getItem(RESET_KEY) ?? '0'
  const dataDir = `idb://gp-erp-preview-${schemaHash}-${generation}`

  const db = new PGlite(dataDir, { extensions: { pg_trgm }, parsers: PREVIEW_PARSERS })
  await db.waitReady
  const state = (
    await db.query<{ has_schema: boolean; seeded: boolean }>(`
      select to_regclass('public.organizations') is not null as has_schema,
             to_regclass('preview_meta.seeded') is not null as seeded`)
  ).rows[0]
  if (state?.has_schema && !state.seeded) {
    // A previous seed was interrupted (e.g. tab closed mid-way): start a fresh preview database.
    await db.close()
    resetPreviewData()
    return new Promise<never>(() => undefined)
  }
  if (!state?.has_schema) {
    await db.exec(shimSql)
    for (const file of files) await db.exec(migrations[file]!)
    await seedPreviewData(db)
    // Completion marker, written last, then flushed to IndexedDB.
    await db.exec('create schema preview_meta; create table preview_meta.seeded (at timestamptz default now()); insert into preview_meta.seeded default values;')
    await db.syncToFs()
  }

  const auth = createPreviewAuth()
  const port = createPglitePort(db, auth.currentUserId)
  return createErpApi(port, auth)
}
