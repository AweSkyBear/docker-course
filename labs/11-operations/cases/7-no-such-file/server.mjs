import { createServer } from 'node:http'

createServer((req, res) => res.end(`hello from case 7, started at ${process.env.STARTED_AT}\n`)).listen(
  3000,
  '0.0.0.0',
  () => console.log('listening on port 3000'),
)

process.on('SIGTERM', () => process.exit(0))
