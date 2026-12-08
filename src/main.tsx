import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'

import { ConfigErrorScreen } from '@/components/common/ConfigErrorScreen'
import { FullPageLoader } from '@/components/common/FullPageLoader'
import { envResult } from '@/config/env'

import './index.css'

const root = createRoot(document.getElementById('root')!)

if (!envResult.success) {
  root.render(<ConfigErrorScreen issues={envResult.error.issues.map((i) => i.message)} />)
} else {
  // The app (and the Supabase client) is only loaded once configuration is valid.
  const App = lazy(() => import('@/app/App'))
  root.render(
    <StrictMode>
      <Suspense fallback={<FullPageLoader />}>
        <App />
      </Suspense>
    </StrictMode>,
  )
}
