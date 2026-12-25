import { createServer } from 'node:http'

createServer((req, res) => res.end('hello from case 1\n')).listen(3000, () => {
  console.log('listening on port 3000')
})

process.on('SIGTERM', () => process.exit(0))
