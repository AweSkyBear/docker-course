// Redis has two small jobs: cache the status list, and wake the worker when someone presses
// "Check now". Both are optional. If Redis is down, Dockyard gets slower, not broken.
import { createClient } from 'redis'
import { config } from './config.mjs'
import { log } from './log.mjs'

const STATUS_KEY = 'dockyard:status'
const WAKE_KEY = 'dockyard:wake'

function connect() {
  if (!config.redisUrl) return null
  const client = createClient({
    url: config.redisUrl,
    disableOfflineQueue: true, // fail at once instead of queueing commands while disconnected
    socket: { connectTimeout: 2000, reconnectStrategy: (retries) => Math.min(retries * 200, 3000) },
  })
  let down = false
  client.on('error', (err) => {
    if (!down) log('warn', 'redis unavailable', { error: err.message || err.code })
    down = true
  })
  client.on('ready', () => {
    if (down) log('info', 'redis is back')
    down = false
  })
  client.connect().catch(() => {}) // failures are reported by the error handler
  return client
}

export const redis = connect()

async function attempt(fn) {
  if (!redis?.isReady) return null
  try {
    return await fn()
  } catch {
    return null
  }
}

export const cachedStatus = () => attempt(() => redis.get(STATUS_KEY))
export const cacheStatus = (json) => attempt(() => redis.set(STATUS_KEY, json, { EX: 5 }))
export const invalidateStatus = () => attempt(() => redis.del(STATUS_KEY))
export const wakeWorker = () => attempt(() => redis.lPush(WAKE_KEY, '1'))

// Blocks until someone pushes a wake-up. Needs its own connection, because BRPOP occupies it.
export function wakeListener(onWake) {
  const client = connect()
  let stopped = false
  const run = async () => {
    while (!stopped && client) {
      if (!client.isReady) {
        await new Promise((r) => setTimeout(r, 500))
        continue
      }
      try {
        if (await client.brPop(WAKE_KEY, 5)) {
          await client.del(WAKE_KEY) // ten clicks need one wake-up
          onWake()
        }
      } catch {
        await new Promise((r) => setTimeout(r, 500))
      }
    }
  }
  run()
  return () => {
    stopped = true
    closeClient(client)
  }
}

function closeClient(client) {
  try {
    if (client?.isOpen) client.destroy()
  } catch {
    // already closed
  }
}

export const closeRedis = () => closeClient(redis)
