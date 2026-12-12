const gatewayUrl = process.env.GATEWAY_URL?.trim()

if (!gatewayUrl) {
  throw new Error('Set GATEWAY_URL in Vercel to the HTTPS URL of the Render gateway.')
}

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

export const config = {
  framework: 'vite',
  installCommand: 'npm ci',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  rewrites: [
    { source: '/api/:path*', destination: gatewayOrigin(gatewayUrl) + '/api/:path*' },
  ],
}
