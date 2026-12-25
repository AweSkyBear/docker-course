import { createServer } from 'node:http'
import { describe, onStop } from './shared.mjs'

const port = Number(process.env.PORT ?? 3000)
const server = createServer((_req, res) => {
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(describe('api')) + '\n')
})
server.listen(port, () => console.log(`api listening on ${port}`))
onStop(() => server.close(() => process.exit(0)))
