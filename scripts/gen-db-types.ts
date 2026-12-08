/**
 * Generates src/types/database.types.ts from the migrations, using PGlite.
 *
 * Interim tool: the output follows the shape of `supabase gen types typescript`
 * so the app is type-safe before a Supabase project exists. Once the hosted
 * project is linked, regenerate with the official CLI (`npm run db:types`)
 * and prefer that output.
 *
 * Run: npm run db:types:local
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { createTestDatabase } from '../supabase/tests/pglite-harness.ts'

interface ColumnRow {
  table_name: string
  relkind: string
  column_name: string
  typname: string
  typtype: string
  elem_typname: string | null
  elem_typtype: string | null
  nullable: boolean
  has_default: boolean
  identity: string
  generated: string
}

const SCALARS: Record<string, string> = {
  uuid: 'string',
  text: 'string',
  varchar: 'string',
  bpchar: 'string',
  citext: 'string',
  date: 'string',
  timestamptz: 'string',
  timestamp: 'string',
  time: 'string',
  interval: 'string',
  numeric: 'number',
  int2: 'number',
  int4: 'number',
  int8: 'number',
  float4: 'number',
  float8: 'number',
  bool: 'boolean',
  json: 'Json',
  jsonb: 'Json',
  void: 'undefined',
}

function tsType(typname: string, typtype: string, elemName?: string | null, elemType?: string | null): string {
  if (elemName) return `${tsType(elemName, elemType ?? 'b')}[]`
  if (typtype === 'e') return `Database["public"]["Enums"]["${typname}"]`
  return SCALARS[typname] ?? 'unknown'
}

const q = (s: string) => (/^[a-z_][a-z0-9_]*$/.test(s) ? s : JSON.stringify(s))

async function main() {
  const db = await createTestDatabase()

  const columns = (
    await db.query<ColumnRow>(`
      select c.relname as table_name, c.relkind::text as relkind, a.attname as column_name,
             t.typname, t.typtype::text as typtype, et.typname as elem_typname, et.typtype::text as elem_typtype,
             not a.attnotnull as nullable, a.atthasdef as has_default, a.attidentity::text as identity,
             a.attgenerated::text as generated
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_type t on t.oid = a.atttypid
        left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
       where n.nspname = 'public' and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped
       order by c.relname, a.attnum`)
  ).rows

  const enums = (
    await db.query<{ typname: string; labels: string[] }>(`
      select t.typname, array_agg(e.enumlabel order by e.enumsortorder) as labels
        from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
       where n.nspname = 'public' group by t.typname order by t.typname`)
  ).rows

  const fks = (
    await db.query<{ table_name: string; name: string; columns: string[]; ref_table: string; ref_columns: string[]; one_to_one: boolean }>(`
      select c.relname as table_name, con.conname as name,
             array(select a.attname from unnest(con.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o) as columns,
             rc.relname as ref_table,
             array(select a.attname from unnest(con.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o) as ref_columns,
             exists (select 1 from pg_index i where i.indrelid = con.conrelid and i.indisunique
                       and (select array_agg(x order by x) from unnest(i.indkey::int2[]) x) = (select array_agg(x order by x) from unnest(con.conkey) x)) as one_to_one
        from pg_constraint con
        join pg_class c on c.oid = con.conrelid
        join pg_namespace n on n.oid = c.relnamespace
        join pg_class rc on rc.oid = con.confrelid
        join pg_namespace rn on rn.oid = rc.relnamespace
       where con.contype = 'f' and n.nspname = 'public' and rn.nspname = 'public'
       order by c.relname, con.conname`)
  ).rows

  const types = new Map(
    (
      await db.query<{ oid: number; typname: string; typtype: string; elem_typname: string | null; elem_typtype: string | null; typrelid: number; relname: string | null }>(`
        select t.oid::int as oid, t.typname, t.typtype::text as typtype, et.typname as elem_typname, et.typtype::text as elem_typtype,
               t.typrelid::int as typrelid, c.relname
          from pg_type t
          left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
          left join pg_class c on c.oid = t.typrelid`)
    ).rows.map((t) => [t.oid, t]),
  )

  const functions = (
    await db.query<{ name: string; arg_names: string[] | null; arg_modes: string[] | null; arg_types: number[]; all_arg_types: number[] | null; nargs: number; ndefaults: number; rettype: number; retset: boolean }>(`
      select p.proname as name, p.proargnames as arg_names, p.proargmodes::text[] as arg_modes,
             p.proargtypes::oid[]::int[] as arg_types, p.proallargtypes::int[] as all_arg_types,
             p.pronargs::int as nargs, p.pronargdefaults::int as ndefaults, p.prorettype::int as rettype, p.proretset as retset
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prokind = 'f'
       order by p.proname`)
  ).rows

  const tables = new Map<string, ColumnRow[]>()
  for (const c of columns) {
    const list = tables.get(c.table_name) ?? []
    list.push(c)
    tables.set(c.table_name, list)
  }

  const typeOf = (oid: number): string => {
    const t = types.get(oid)
    if (!t) return 'unknown'
    if (t.typtype === 'c' && t.relname && tables.has(t.relname)) {
      return `Database["public"]["Tables"]["${t.relname}"]["Row"]`
    }
    return tsType(t.typname, t.typtype, t.elem_typname, t.elem_typtype)
  }

  const out: string[] = []
  out.push(`/**
 * GENERATED by scripts/gen-db-types.ts from supabase/migrations (via PGlite).
 * Do not edit by hand. Regenerate with \`npm run db:types:local\`, or — once the
 * Supabase project is linked — with the official \`npm run db:types\`.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: {`)

  const relName = (kind: string) => [...tables.entries()].filter(([, cols]) => cols[0]!.relkind === kind)
  const relationshipsFor = (name: string) =>
    fks
      .filter((f) => f.table_name === name)
      .map(
        (f) =>
          `          {\n            foreignKeyName: "${f.name}"\n            columns: [${f.columns.map((c) => `"${c}"`).join(', ')}]\n            isOneToOne: ${f.one_to_one}\n            referencedRelation: "${f.ref_table}"\n            referencedColumns: [${f.ref_columns.map((c) => `"${c}"`).join(', ')}]\n          },`,
      )
      .join('\n')

  for (const [name, cols] of relName('r')) {
    const row = cols.map((c) => `          ${q(c.column_name)}: ${tsType(c.typname, c.typtype, c.elem_typname, c.elem_typtype)}${c.nullable ? ' | null' : ''}`)
    const insert = cols.map((c) => {
      const t = tsType(c.typname, c.typtype, c.elem_typname, c.elem_typtype) + (c.nullable ? ' | null' : '')
      if (c.identity === 'a' || c.generated === 's') return `          ${q(c.column_name)}?: never`
      const optional = c.nullable || c.has_default || c.identity === 'd'
      return `          ${q(c.column_name)}${optional ? '?' : ''}: ${t}`
    })
    const update = cols.map((c) => {
      const t = tsType(c.typname, c.typtype, c.elem_typname, c.elem_typtype) + (c.nullable ? ' | null' : '')
      if (c.identity === 'a' || c.generated === 's') return `          ${q(c.column_name)}?: never`
      return `          ${q(c.column_name)}?: ${t}`
    })
    const rels = relationshipsFor(name)
    out.push(`      ${name}: {
        Row: {
${row.join('\n')}
        }
        Insert: {
${insert.join('\n')}
        }
        Update: {
${update.join('\n')}
        }
        Relationships: [${rels ? `\n${rels}\n        ` : ''}]
      }`)
  }
  out.push(`    }
    Views: {`)
  for (const [name, cols] of relName('v')) {
    const row = cols.map((c) => `          ${q(c.column_name)}: ${tsType(c.typname, c.typtype, c.elem_typname, c.elem_typtype)} | null`)
    out.push(`      ${name}: {
        Row: {
${row.join('\n')}
        }
        Relationships: []
      }`)
  }
  out.push(`    }
    Functions: {`)
  for (const f of functions) {
    const names = f.arg_names ?? []
    const modes = f.arg_modes ?? names.map(() => 'i')
    const allTypes = f.all_arg_types ?? f.arg_types
    const inputs: string[] = []
    const outputs: string[] = []
    let inputIndex = 0
    names.forEach((n, i) => {
      const mode = modes[i] ?? 'i'
      const t = typeOf(allTypes[i]!)
      if (mode === 'i' || mode === 'b' || mode === 'v') {
        const optional = inputIndex >= f.nargs - f.ndefaults
        inputs.push(`          ${q(n)}${optional ? '?' : ''}: ${t}`)
        inputIndex++
      }
      if (mode === 't' || mode === 'o' || mode === 'b') outputs.push(`          ${q(n)}: ${t}`)
    })
    let returns: string
    if (outputs.length > 0) returns = `{\n${outputs.join('\n')}\n        }[]`
    else returns = typeOf(f.rettype) + (f.retset ? '[]' : '')
    out.push(`      ${f.name}: {
        Args: ${inputs.length ? `{\n${inputs.join('\n')}\n        }` : 'never'}
        Returns: ${returns}
      }`)
  }
  out.push(`    }
    Enums: {`)
  for (const e of enums) out.push(`      ${e.typname}: ${e.labels.map((l) => `"${l}"`).join(' | ')}`)
  out.push(`    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type PublicSchema = Database["public"]

export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"]
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"]
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"]
export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"]
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T]

export const Constants = {
  public: {
    Enums: {
${enums.map((e) => `      ${e.typname}: [${e.labels.map((l) => `"${l}"`).join(', ')}],`).join('\n')}
    },
  },
} as const
`)

  const target = path.resolve(import.meta.dirname, '..', 'src', 'types', 'database.types.ts')
  writeFileSync(target, out.join('\n'))
  await db.close()
  console.log(`Wrote ${target}: ${relName('r').length} tables, ${relName('v').length} views, ${functions.length} functions, ${enums.length} enums`)
}

await main()
