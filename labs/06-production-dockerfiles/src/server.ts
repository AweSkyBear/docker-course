import { setTimeout as sleep } from 'node:timers/promises'
import express from 'express'

const port = Number(process.env.PORT ?? 3000)
const app = express()
let shuttingDown = false

app.get('/', (_req, res) => {
  res.json({ service: 'links-api', pid: process.pid, uid: process.getuid?.() })
})

// Slow on purpose: proves that a request in flight survives `docker stop`.
app.get('/slow', async (req, res) => {
  const ms = Math.min(Number(req.query.ms ?? 2000), 8000)
  await sleep(ms)
  res.json({ waitedMs: ms })
})

// Liveness: "is this process able to answer at all?" It checks no dependencies.
app.get('/livez', (_req, res) => {
  res.send('ok')
})

// Readiness: "should this instance get traffic right now?" It turns 503 while draining.
app.get('/readyz', (_req, res) => {
  res.status(shuttingDown ? 503 : 200).send(shuttingDown ? 'draining' : 'ready')
})

const server = app.listen(port, () => {
  console.log(`listening on ${port} as pid ${process.pid}, uid ${process.getuid?.()}`)
})

function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  const started = Date.now()
  console.log(`${signal} received, draining`)

  // Stop accepting connections, let running requests finish, close idle keep-alive sockets.
  server.close(() => {
    console.log(`drained in ${Date.now() - started} ms, bye`)
    process.exit(0)
  })
  server.closeIdleConnections()

  // Safety net: leave on our own terms before Docker sends SIGKILL at 10 s.
  setTimeout(() => {
    console.error('drain timed out, exiting anyway')
    process.exit(1)
  }, 8000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
