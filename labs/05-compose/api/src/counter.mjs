// Page counter in Redis. Uses a Redis inline command over a plain socket, so it needs no client library.
import { connect } from 'node:net'

const host = process.env.REDIS_HOST

// Resolves to the new count, or to null when Redis is not configured or not reachable:
// a broken counter must not take the guestbook down.
export function countVisit() {
  if (!host) return Promise.resolve(null)
  return new Promise((resolve) => {
    const socket = connect({ host, port: 6379, timeout: 1000 })
    let reply = ''
    socket.on('connect', () => socket.write('INCR visits\r\n'))
    socket.on('data', (chunk) => {
      reply += chunk
      if (!reply.includes('\r\n')) return
      socket.end()
      const match = reply.match(/^:(\d+)/)
      resolve(match ? Number(match[1]) : null)
    })
    socket.on('timeout', () => socket.destroy(new Error('timeout')))
    socket.on('error', (err) => {
      console.error(`counter unavailable: ${err.message}`)
      resolve(null)
    })
  })
}
