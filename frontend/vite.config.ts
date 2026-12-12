import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

export default defineConfig(({ command, mode }) => {
  const gatewayUrl = loadEnv(mode, process.cwd(), '').GATEWAY_URL?.trim()
  if (command === 'build' && process.env.VERCEL === '1' && !gatewayUrl) {
    throw new Error('Set GATEWAY_URL in Vercel to the HTTPS origin of the Render gateway.')
  }

  const proxy = { '/api': { target: gatewayUrl || 'http://localhost:3000', changeOrigin: true } }

  return {
    plugins: [
      react(),
      viteStaticCopy({ targets: [{ src: 'node_modules/pdfjs-dist/{cmaps,iccs,standard_fonts,wasm}', dest: 'assets/pdfjs' }] }),
    ],
    server: { proxy },
    preview: { proxy },
  }
})
