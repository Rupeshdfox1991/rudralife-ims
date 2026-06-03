import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // The shared package is TS-only (no compiled JS yet) — alias the import
      // specifier directly to its source so Vite skips dep pre-bundling.
      '@rudralife/shared/rbac': fileURLToPath(new URL('../../packages/shared/src/rbac.ts', import.meta.url)),
      '@rudralife/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
    },
  },
  optimizeDeps: {
    // Keep our shared workspace out of the dep scan entirely; it's source TS.
    exclude: ['@rudralife/shared'],
  },
  server: {
    port: 5190,
    host: true,
    proxy: {
      // /api → Fastify on :4000 during dev. Production nginx does the same.
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: false,
      },
    },
  },
})
