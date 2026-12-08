import { createClient } from '@supabase/supabase-js'

import { requireEnv } from '@/config/env'
import type { Database } from '@/types/database.types'

const env = requireEnv()

/**
 * Browser Supabase client. Uses the PUBLIC publishable (anon) key only;
 * all data access is enforced by Postgres Row Level Security.
 */
export const supabase = createClient<Database>(
  env.VITE_SUPABASE_URL,
  env.VITE_SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
)
