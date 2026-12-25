// "hello": says which pod and which version answered. Zero dependencies.
import { createServer } from 'node:http'
import { hostname } from 'node:os'

const version = process.env.VERSION ?? 'dev'
const greeting = process.env.GREETING ?? 'hello'
const broken = process.env.BROKEN === '1' // baked into the v3 image: starts, but is never ready
let wedged = false // flipped by POST /wedge to simulate a deadlock

const server = createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'text/plain' })
    res.end(body + '\n')
  }

  if (req.url === '/livez') return wedged ? send(500, 'wedged') : send(200, 'alive')
  if (req.url === '/readyz') return broken || wedged ? send(503, 'not ready') : send(200, 'ready')
  if (req.url === '/wedge' && req.method === 'POST') {
    wedged = true
    console.log('wedged on request')
    return send(200, `${hostname()} is now wedged`)
  }
  send(200, `${greeting} from ${hostname()} running ${version}`)
})

server.listen(3000, '0.0.0.0', () => console.log(`hello ${version} listening on port 3000`))

process.on('SIGTERM', () => {
  console.log('SIGTERM received, finishing open requests')
  server.close(() => process.exit(0))
  server.closeIdleConnections()
})
