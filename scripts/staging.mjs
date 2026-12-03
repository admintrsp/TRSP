import { preview } from 'vite'
import apply from '../api/apply.js'

if (process.env.VERCEL_ENV || process.env.HEADQUARTERS_INTAKE_URL !== 'http://127.0.0.1:58431/api/applications/public-intake' || !process.env.TRSP_PUBLIC_INTAKE_SECRET) {
  throw new Error('The Staging website requires the local Staging intake bridge.')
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
  preview: { host: '127.0.0.1', port: 58433, strictPort: true },
  plugins: [{
    name: 'staging-public-intake',
    configurePreviewServer(server) { server.middlewares.use(serveApi) },
  }],
})
