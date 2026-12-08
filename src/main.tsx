import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { ConfigErrorScreen } from '@/components/common/ConfigErrorScreen'
import { FullPageLoader } from '@/components/common/FullPageLoader'
import { envResult } from '@/config/env'
import type { ErpApi } from '@/data/erp-api'

import './index.css'

const root = createRoot(document.getElementById('root')!)

async function start() {
  root.render(<FullPageLoader label="Starting…" />)
  let api: ErpApi

  // DEVELOPMENT PREVIEW: only in `vite` dev server AND only when explicitly
  // enabled. `import.meta.env.DEV` is the literal `false` in production builds,
  // so this branch — and the PGlite preview module — is removed from them.
  if (import.meta.env.DEV && import.meta.env.VITE_DEV_PREVIEW === 'true') {
    root.render(<FullPageLoader label="Preparing development preview database…" />)
    const { createPreviewApi } = await import('@/preview')
    api = await createPreviewApi()
  } else {
    if (!envResult.success) {
      root.render(<ConfigErrorScreen issues={envResult.error.issues.map((i) => i.message)} />)
      return
    }
    const { createSupabaseApi } = await import('@/data/supabase-api')
    api = createSupabaseApi()
  }

  const { default: App } = await import('@/app/App')
  root.render(
    <StrictMode>
      <App api={api} />
    </StrictMode>,
  )
}

start().catch((error: unknown) => {
  root.render(<ConfigErrorScreen issues={[error instanceof Error ? error.message : String(error)]} />)
})
