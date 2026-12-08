/** Error surfaced to the UI. `code` is the Postgres SQLSTATE when available. */
export class AppError extends Error {
  readonly code: string | null

  constructor(message: string, code: string | null = null) {
    super(message)
    this.name = 'AppError'
    this.code = code
  }

  get isPermissionDenied(): boolean {
    return this.code === '42501'
  }
}

const FRIENDLY: Record<string, string> = {
  '23505': 'This value already exists (duplicate code, SKU, barcode or name).',
  '23503': 'This record refers to something that does not exist or is still in use.',
  '23514': 'A value is outside the allowed range or format.',
  '42501': 'You do not have permission to do this.',
  PGRST301: 'Your session has expired. Please sign in again.',
}

/** Normalises Supabase/PostgREST/PGlite errors into AppError with a readable message. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error
  const e = error as { message?: string; code?: string; details?: string } | null
  const code = e?.code ?? null
  const raw = e?.message ?? 'Unexpected error'
  // Messages raised by our own SQL functions are already user-friendly.
  const isCustom = code === 'P0001' || code === 'P0002' || code === '22023' || code === '28000'
  if (isCustom) return new AppError(raw, code)
  if (code === '42501' && /Permission denied:/.test(raw)) return new AppError(raw, code)
  if (code === '23514' && /constraint/.test(raw)) return new AppError(`${FRIENDLY[code]} (${raw})`, code)
  return new AppError(code && FRIENDLY[code] ? FRIENDLY[code] : raw, code)
}

export function errorMessage(error: unknown): string {
  return toAppError(error).message
}
