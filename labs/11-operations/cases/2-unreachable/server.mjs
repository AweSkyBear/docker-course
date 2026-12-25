import { createServer } from 'node:http'

const host = process.env.HOST ?? '127.0.0.1'

createServer((req, res) => res.end('hello from case 2\n')).listen(3000, host, () => {
  console.log(`listening on http://${host}:3000`)
})

process.on('SIGTERM', () => process.exit(0))
