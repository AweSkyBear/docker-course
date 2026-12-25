// One image, two roles: ROLE=api serves requests, ROLE=worker starts once the api is healthy.
import { createServer } from 'node:http'

process.on('SIGTERM', () => process.exit(0))

if (process.env.ROLE === 'worker') {
  console.log('worker started: the api is healthy')
  setInterval(() => {}, 60_000)
} else {
  createServer((req, res) => {
    if (req.url === '/healthz') return res.end('ok\n')
    res.end('hello from case 6\n')
  }).listen(3000, '0.0.0.0', () => console.log('listening on port 3000'))
}
