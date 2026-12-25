// The API: counts visits in Redis, and shows what it sees about the caller on /whoami.
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { hostname } from 'node:os'

const HOST = process.env.HOST ?? '0.0.0.0'
const PORT = Number(process.env.PORT ?? 3000)
const STORE_HOST = process.env.STORE_HOST ?? 'store'
const STORE_PORT = Number(process.env.STORE_PORT ?? 6379)

// Redis accepts plain-text "inline commands", so one INCR needs no client library:
// we send "INCR visits" and read back ":42".
function increment(key) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: STORE_HOST, port: STORE_PORT, timeout: 2000 })
    let reply = ''
    socket.on('connect', () => socket.write(`INCR ${key}\r\n`))
    socket.on('data', (chunk) => {
      reply += chunk
      if (!reply.includes('\r\n')) return
      socket.end()
      const match = reply.match(/^:(\d+)/)
      match ? resolve(Number(match[1])) : reject(new Error(`unexpected reply: ${reply.trim()}`))
    })
    socket.on('timeout', () => socket.destroy(new Error(`timeout connecting to ${STORE_HOST}:${STORE_PORT}`)))
    socket.on('error', reject)
  })
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body) + '\n')
}

const server = createServer(async (req, res) => {
  console.log(`${req.method} ${req.url}`)
  if (req.url === '/') {
    try {
      return json(res, 200, { visits: await increment('visits'), servedBy: hostname() })
    } catch (err) {
      console.error(`store error: ${err.message}`)
      return json(res, 503, { error: 'store unavailable', detail: err.message })
    }
  }
  if (req.url === '/whoami') {
    return json(res, 200, {
      socketAddress: req.socket.remoteAddress,
      host: req.headers.host,
      forwardedFor: req.headers['x-forwarded-for'] ?? null,
      forwardedProto: req.headers['x-forwarded-proto'] ?? null,
    })
  }
  json(res, 404, { error: `api has no route ${req.url}` })
})

server.listen(PORT, HOST, () => console.log(`api listening on ${HOST}:${PORT}`))
process.on('SIGTERM', () => {
  server.close(() => process.exit(0))
  server.closeAllConnections()
})
