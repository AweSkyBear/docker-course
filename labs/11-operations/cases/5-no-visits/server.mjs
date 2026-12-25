import { appendFileSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

const file = '/data/visits.log'
appendFileSync(file, '') // fail at startup, not on the first request

createServer((req, res) => {
  appendFileSync(file, new Date().toISOString() + '\n')
  res.end(`visits: ${readFileSync(file, 'utf8').trim().split('\n').length}\n`)
}).listen(3000, '0.0.0.0', () => console.log('listening on port 3000'))

process.on('SIGTERM', () => process.exit(0))
