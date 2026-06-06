import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const BACKEND_HTTP = process.env.BACKEND_URL ?? 'http://localhost:8000'
const BACKEND_WS   = BACKEND_HTTP.replace(/^http/, 'ws')

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': BACKEND_HTTP,
      '/ws': {
        target: BACKEND_WS,
        ws: true,
      },
    },
  },
})
