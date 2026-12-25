import { writeFileSync } from 'node:fs'
import { closeRedis, invalidateStatus, wakeListener } from './cache.mjs'
import { config } from './config.mjs'
import { claimDue, deleteOldChecks, pool, saveCheck } from './db.mjs'
import { log } from './log.mjs'
import { checkUrl } from './target.mjs'

let stopping = false
let wake = () => {}
let woken = false
const onWake = () => {
  woken = true
  wake()
}
const stopListening = wakeListener(onWake)

function sleep(ms) {
  if (woken || stopping) {
    woken = false
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    wake = () => {
      clearTimeout(timer)
      woken = false
      resolve()
    }
  })
}

async function checkOne(monitor) {
  const result = await checkUrl(monitor.url, {
    allowedPrivateTargets: config.allowedPrivateTargets,
    timeoutMs: config.checkTimeoutMs,
  })
  await saveCheck(monitor.id, result)
  log(result.ok ? 'info' : 'warn', 'checked', { monitor: monitor.id, url: monitor.url, ...result })
}

let nextCleanup = 0

async function tick() {
  let batch
  do {
    batch = await claimDue(10)
    await Promise.all(batch.map(checkOne))
    if (batch.length) await invalidateStatus()
  } while (batch.length === 10 && !stopping)

  if (Date.now() > nextCleanup) {
    const deleted = await deleteOldChecks()
    if (deleted) log('info', 'deleted old checks', { deleted })
    nextCleanup = Date.now() + 3_600_000
  }
  // The health check looks at this file's age. It is only touched after a successful round, so a
  // worker that is "running" but cannot reach the database turns unhealthy.
  writeFileSync(config.heartbeatFile, String(Date.now()))
}

function stop(signal) {
  if (stopping) return
  stopping = true
  log('info', 'shutting down', { signal })
  setTimeout(() => {
    log('error', 'shutdown timed out')
    process.exit(1)
  }, 8000).unref()
  wake()
}
process.on('SIGTERM', () => stop('SIGTERM'))
process.on('SIGINT', () => stop('SIGINT'))

log('info', 'worker started', { version: config.version, pollMs: config.pollMs })
while (!stopping) {
  try {
    await tick() // a running round always finishes: results are never thrown away
  } catch (err) {
    log('error', 'round failed', { error: err.message || err.code })
  }
  await sleep(config.pollMs)
}
stopListening()
closeRedis()
await pool.end()
log('info', 'bye')
process.exit(0)
