import { createHash, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import { cacheStatus, cachedStatus, closeRedis, invalidateStatus, wakeWorker } from './cache.mjs'
import { config } from './config.mjs'
import { addMonitor, listMonitors, markDue, pool, recentChecks, removeMonitor } from './db.mjs'
import { log } from './log.mjs'
import { parseTarget, TargetError } from './target.mjs'

let shuttingDown = false

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function send(res, status, body, headers = {}) {
  const json = typeof body === 'string' ? body : JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers })
  res.end(status === 204 ? undefined : json)
}

async function readJson(req) {
  let raw = ''
  for await (const chunk of req.setEncoding('utf8')) {
    raw += chunk
    if (raw.length > 10_000) throw new HttpError(413, 'body too large')
  }
  try {
    const body = JSON.parse(raw)
    if (body && typeof body === 'object') return body
  } catch {
    // fall through
  }
  throw new HttpError(400, 'body must be a JSON object')
}

const digest = (s) => createHash('sha256').update(s).digest()

function requireAdmin(req) {
  if (!config.adminToken) return // open in development; compose.prod.yaml sets REQUIRE_ADMIN_TOKEN
  const given = (req.headers.authorization ?? '').replace(/^Bearer /, '')
  if (!timingSafeEqual(digest(given), digest(config.adminToken))) throw new HttpError(401, 'admin token required')
}

async function route(req, res) {
  const { pathname } = new URL(req.url, 'http://api')
  const key = `${req.method} ${pathname}`

  // Liveness: the process answers. Never look at dependencies here.
  if (key === 'GET /healthz') return send(res, 200, { status: 'ok', version: config.version })

  // Readiness: can this instance do its job? Postgres is required, Redis is not.
  if (key === 'GET /readyz') {
    if (shuttingDown) return send(res, 503, { status: 'shutting down' })
    try {
      await pool.query('SELECT 1')
      return send(res, 200, { status: 'ready' })
    } catch (err) {
      return send(res, 503, { status: 'database unavailable', error: err.code || err.message })
    }
  }

  if (key === 'GET /api/monitors') {
    const hit = await cachedStatus()
    if (hit) return send(res, 200, hit, { 'x-cache': 'hit' })
    const json = JSON.stringify({ monitors: await listMonitors() })
    await cacheStatus(json)
    return send(res, 200, json, { 'x-cache': 'miss' })
  }

  if (key === 'POST /api/monitors') {
    requireAdmin(req)
    const body = await readJson(req)
    const { url } = parseTarget(body.url, config.allowedPrivateTargets)
    const name = String(body.name || url.host).trim().slice(0, 80)
    const monitor = await addMonitor({ name, url: url.href })
    if (!monitor) throw new HttpError(409, `limit of ${config.maxMonitors} monitors reached`)
    await invalidateStatus()
    await wakeWorker()
    return send(res, 201, monitor, { location: `/api/monitors/${monitor.id}/checks` })
  }

  const match = pathname.match(/^\/api\/monitors\/(\d{1,9})(\/checks?)?$/)
  if (match) {
    const id = Number(match[1])
    const action = `${req.method} ${match[2] ?? ''}`
    if (action === 'GET /checks') return send(res, 200, { checks: await recentChecks(id) })
    if (action === 'DELETE ') {
      requireAdmin(req)
      if (!(await removeMonitor(id))) throw new HttpError(404, 'no such monitor')
      await invalidateStatus()
      return send(res, 204, '')
    }
    if (action === 'POST /check') {
      requireAdmin(req)
      if (!(await markDue(id))) throw new HttpError(404, 'no such monitor')
      await wakeWorker() // only a hint: without Redis the worker still finds it on its next poll
      return send(res, 202, { status: 'queued' })
    }
  }
  throw new HttpError(404, 'not found')
}

const server = http.createServer(async (req, res) => {
  const started = performance.now()
  res.on('finish', () => {
    if (req.url === '/healthz' || req.url === '/readyz') return
    log('info', 'request', {
      method: req.method, path: req.url.split('?')[0], status: res.statusCode, ms: Math.round(performance.now() - started),
    })
  })
  try {
    await route(req, res)
  } catch (err) {
    if (res.headersSent) return res.destroy()
    if (err instanceof HttpError) return send(res, err.status, { error: err.message })
    if (err instanceof TargetError) return send(res, 422, { error: err.message })
    log('error', 'unhandled error', { error: err.message, stack: err.stack })
    send(res, 500, { error: 'internal error' })
  }
})

server.listen(config.port, () => log('info', 'api listening', { port: config.port, version: config.version }))

async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  log('info', 'shutting down', { signal })
  // docker stop sends SIGKILL after 10 s. Give up slightly earlier so we can log it ourselves.
  setTimeout(() => {
    log('error', 'shutdown timed out')
    process.exit(1)
  }, 8000).unref()
  await new Promise((resolve) => {
    server.close(resolve) // stop accepting, let running requests finish
    server.closeIdleConnections()
  })
  await pool.end()
  closeRedis()
  log('info', 'bye')
  process.exit(0)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
