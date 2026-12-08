import { supabase } from '@/lib/supabase'

import { createErpApi } from './erp-api'
import { createSupabaseAuthPort, createSupabaseDbPort } from './supabase-adapter'

/** Production API: Supabase (PostgREST + RLS + Postgres functions). */
export function createSupabaseApi() {
  return createErpApi(createSupabaseDbPort(supabase), createSupabaseAuthPort(supabase))
}
