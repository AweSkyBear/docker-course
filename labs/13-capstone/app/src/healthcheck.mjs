// Used by Docker health checks: node src/healthcheck.mjs api|worker. Exit 0 = healthy.
// Written in Node so the image needs neither curl nor wget.
import { statSync } from 'node:fs'

const role = process.argv[2]
try {
  if (role === 'api') {
    const res = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/readyz`, { signal: AbortSignal.timeout(2500) })
    if (!res.ok) throw new Error(`readyz answered ${res.status}: ${await res.text()}`)
  } else if (role === 'worker') {
    const age = Date.now() - statSync(process.env.HEARTBEAT_FILE || '/tmp/heartbeat').mtimeMs
    if (age > 60_000) throw new Error(`last heartbeat was ${Math.round(age / 1000)} s ago`)
  } else {
    throw new Error('usage: healthcheck.mjs api|worker')
  }
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
