/**
 * PLACEHOLDER — regenerate after creating migrations:
 *   npm run db:types        (from local Supabase)
 * or
 *   npx supabase gen types typescript --project-id <ref> > src/types/database.types.ts
 *
 * Do not hand-edit once generated.
 */
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: Record<never, never>
    Views: Record<never, never>
    Functions: Record<never, never>
    Enums: Record<never, never>
    CompositeTypes: Record<never, never>
  }
}
