// All configuration comes from environment variables. Secrets come from files: DB_PASSWORD_FILE wins
// over DB_PASSWORD, so nothing sensitive has to appear in `docker inspect`.
import { readFileSync } from 'node:fs'

function secret(name) {
  const file = process.env[`${name}_FILE`]
  if (file) return readFileSync(file, 'utf8').trim()
  return process.env[name] ?? ''
}

function int(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer, got "${raw}"`)
  return n
}

export const config = {
  port: int('PORT', 3000),
  version: process.env.APP_VERSION || 'dev',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: int('DB_PORT', 5432),
    user: process.env.DB_USER || 'dockyard',
    database: process.env.DB_NAME || 'dockyard',
    password: secret('DB_PASSWORD'),
  },
  redisUrl: process.env.REDIS_URL || '', // empty: run without a cache
  adminToken: secret('ADMIN_TOKEN'), // empty: writes are open (development only)
  requireAdminToken: process.env.REQUIRE_ADMIN_TOKEN === 'true',
  maxMonitors: int('MAX_MONITORS', 50),
  // Worker
  pollMs: int('POLL_MS', 5000),
  checkTimeoutMs: int('CHECK_TIMEOUT_MS', 5000),
  // Exact host:port pairs that may resolve to private addresses. Empty in production.
  allowedPrivateTargets: (process.env.ALLOWED_PRIVATE_TARGETS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  heartbeatFile: process.env.HEARTBEAT_FILE || '/tmp/heartbeat',
}

if (config.requireAdminToken && config.adminToken.length < 16) {
  throw new Error('REQUIRE_ADMIN_TOKEN=true but ADMIN_TOKEN_FILE is missing or shorter than 16 characters')
}
