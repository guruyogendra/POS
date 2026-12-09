import type { Database } from '@/types/database.types'

/**
 * A small, typed database port. The ERP API is written once against this
 * interface; two adapters implement it:
 *  - supabase-adapter.ts : production, via supabase-js (PostgREST + RLS)
 *  - src/preview/*       : DEV-ONLY preview, the same migrations running in PGlite
 */
type Schema = Database['public']

export type TableName = keyof Schema['Tables']
export type ViewName = keyof Schema['Views']
export type RelationName = TableName | ViewName
export type RowOf<R extends RelationName> = R extends TableName
  ? Schema['Tables'][R]['Row']
  : R extends ViewName
    ? Schema['Views'][R]['Row']
    : never
export type InsertOf<T extends TableName> = Schema['Tables'][T]['Insert']
export type UpdateOf<T extends TableName> = Schema['Tables'][T]['Update']
export type FnName = keyof Schema['Functions']
export type FnArgs<F extends FnName> = Schema['Functions'][F]['Args']
export type FnReturns<F extends FnName> = Schema['Functions'][F]['Returns']
/** No-argument functions are typed `never` (interim generator) or `Record<PropertyKey, never>` (official CLI). */
export type RpcArgs<F extends FnName> = [FnArgs<F>] extends [never]
  ? []
  : FnArgs<F> extends Record<PropertyKey, never>
    ? [args?: FnArgs<F>]
    : [FnArgs<F>]

export type FilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'ilike' | 'in' | 'is'

export interface Filter<R> {
  col: keyof R & string
  op: FilterOp
  value: string | number | boolean | null | (string | number)[]
}

export interface SelectOptions<R> {
  /** All must match (AND). */
  filters?: Filter<R>[]
  /** At least one must match (OR), combined with `filters` by AND. */
  anyOf?: Filter<R>[]
  order?: { col: keyof R & string; ascending?: boolean }[]
  limit?: number
}

export interface DbPort {
  select<R extends RelationName>(relation: R, options?: SelectOptions<RowOf<R>>): Promise<RowOf<R>[]>
  insert<T extends TableName>(table: T, row: InsertOf<T>): Promise<RowOf<T>>
  update<T extends TableName>(table: T, patch: UpdateOf<T>, match: Partial<Record<keyof RowOf<T> & string, string>>): Promise<RowOf<T>[]>
  /** Deletes matching rows (RLS applies); returns the deleted rows. */
  delete<T extends TableName>(table: T, match: Partial<Record<keyof RowOf<T> & string, string>>): Promise<RowOf<T>[]>
  rpc<F extends FnName>(fn: F, ...args: RpcArgs<F>): Promise<FnReturns<F>>
}

/** Removes characters that would break a PostgREST or-filter / LIKE pattern. */
export function sanitizeSearch(term: string): string {
  return term.replace(/[%_,()\\*]/g, ' ').trim()
}
