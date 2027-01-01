import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'PIGGYNEST_')
  // Extra Host names `npm run phone` answers to, such as the Tailscale name. Only exact names
  // pass (`*` and `.ts.net` are ignored), so the DNS rebinding protection stays on.
  const allowedHosts = (env.PIGGYNEST_ALLOWED_HOSTS ?? '')
    .split(',')
    .map(host => host.trim().toLowerCase())
    .filter(host => /^[a-z0-9][a-z0-9.-]*$/.test(host))

  return {
    plugins: [react()],
    // `npm run phone`: the built pages and the API share one local address.
    preview: {
      host: '127.0.0.1',
      port: 4174,
      strictPort: true,
      allowedHosts,
      proxy: { '/api': { target: env.PIGGYNEST_BACKEND_URL || 'http://127.0.0.1:8000' } },
    },
  }
})
