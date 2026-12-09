import { preview } from 'vite'
import apply from '../api/apply.js'

const pair = process.env.TRSP_STAGING_PAIR ?? 'current'
if (!['current', 'recovery'].includes(pair)) throw new Error('Unknown Staging pair.')
process.env.TRSP_STAGING_PAIR = pair
const hqPort = pair === 'current' ? 58431 : 58432
const independent = process.env.TRSP_SANDBOX_EDGE_INTAKE === 'true'
const ready = independent
  ? pair === 'current' && process.env.SANDBOX_APPLICATION_CALLER_SECRET && process.env.VERCEL_OIDC_TOKEN
  : process.env.HEADQUARTERS_INTAKE_URL === `http://127.0.0.1:${hqPort}/api/applications/public-intake` && process.env.TRSP_PUBLIC_INTAKE_SECRET
if (process.env.VERCEL || process.env.VERCEL_ENV || !ready) {
  throw new Error('The Sandbox website requires its approved intake configuration.')
}
async function serveApi(req, res, next) {
  if (req.url === '/api/apply') {
    try {
      const chunks = []
      let length = 0
      for await (const chunk of req) {
        length += chunk.length
        if (length > 16000) { res.writeHead(413).end(); return }
        chunks.push(chunk)
      }
      req.body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
      res.status = (status) => { res.statusCode = status; return res }
      res.json = (body) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
      return await apply(req, res)
    } catch {
      res.writeHead(400).end()
      return
    }
  }
  if (req.url?.startsWith('/api/')) { res.writeHead(404).end(); return }
  next()
}
await preview({
  envDir: false,
  preview: { host: '127.0.0.1', port: pair === 'current' ? 58433 : 58434, strictPort: true },
  plugins: [{
    name: 'staging-public-intake',
    configurePreviewServer(server) { server.middlewares.use(serveApi) },
  }],
})
