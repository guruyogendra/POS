import { z } from 'zod'

/**
 * Browser-exposed environment variables.
 * Only PUBLIC values belong here (Vite inlines VITE_* vars into the bundle).
 * The Supabase service-role / secret key must never be referenced from frontend code.
 */
const envSchema = z.object({
  VITE_SUPABASE_URL: z.url({ error: 'VITE_SUPABASE_URL is missing or not a valid URL' }),
  VITE_SUPABASE_PUBLISHABLE_KEY: z
    .string({ error: 'VITE_SUPABASE_PUBLISHABLE_KEY is required' })
    .min(1, { error: 'VITE_SUPABASE_PUBLISHABLE_KEY is required' }),
})

export type Env = z.infer<typeof envSchema>

export const envResult = envSchema.safeParse(import.meta.env)

export function requireEnv(): Env {
  if (!envResult.success) {
    throw new Error(
      `Invalid environment configuration:\n${envResult.error.issues.map((i) => `- ${i.message}`).join('\n')}`,
    )
  }
  return envResult.data
}
