import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // PGlite (dev preview only) ships its own WASM; let Vite serve it untouched.
  optimizeDeps: {
    exclude: ['@electric-sql/pglite'],
  },
})
