import { createContext, useContext } from 'react'

import type { ErpApi } from './erp-api'

export const ApiContext = createContext<ErpApi | null>(null)

/** The ERP API (Supabase in production; PGlite only in the dev preview). */
export function useApi(): ErpApi {
  const api = useContext(ApiContext)
  if (!api) throw new Error('useApi must be used inside <ApiContext.Provider>')
  return api
}
