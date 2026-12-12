function gatewayOrigin(url: string) {
  const message = 'GATEWAY_URL must be an HTTPS origin, for example https://gatekeeper-gateway.onrender.com.'
  let parsed: URL

  try {
    parsed = new URL(url)
  } catch {
    throw new Error(message)
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
      parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new Error(message)
  }

  return parsed.origin
}

type VercelConfig = {
  framework: 'vite'
  installCommand: string
  buildCommand: string
  outputDirectory: string
  rewrites: { source: string; destination: string }[]
}

// Vercel can read this literal during project import, before build variables are available.
export const config: VercelConfig = {
  framework: 'vite',
  installCommand: 'npm ci',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [],
}

const gatewayUrl = process.env.GATEWAY_URL?.trim()
if (gatewayUrl) {
  config.rewrites.push({
    source: '/api/:path*',
    destination: gatewayOrigin(gatewayUrl) + '/api/:path*',
  })
}
