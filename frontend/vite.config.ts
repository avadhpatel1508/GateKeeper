import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

export default defineConfig(({ mode }) => {
  const { GATEWAY_URL = 'http://localhost:3000' } = loadEnv(mode, process.cwd(), '')
  const proxy = { '/api': { target: GATEWAY_URL, changeOrigin: true } }

  return {
    plugins: [
      react(),
      viteStaticCopy({ targets: [{ src: 'node_modules/pdfjs-dist/{cmaps,iccs,standard_fonts,wasm}', dest: 'assets/pdfjs' }] }),
    ],
    server: { proxy },
    preview: { proxy },
  }
})
