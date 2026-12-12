import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { GATEWAY_URL = 'http://localhost:3000' } = loadEnv(mode, process.cwd(), '')
  const proxy = { '/api': { target: GATEWAY_URL, changeOrigin: true } }

  return { plugins: [react()], server: { proxy }, preview: { proxy } }
})
