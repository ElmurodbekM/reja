import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

// Pin caches to web/node_modules even when vitest is started from a subdirectory.
const cacheDir = fileURLToPath(new URL('./node_modules/.vite', import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  cacheDir,
  server: {
    proxy: { '/api': 'http://localhost:8080' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    env: { TZ: 'America/New_York' },
  },
})
