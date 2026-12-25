import pg from 'pg'
import { config } from './config.mjs'
import { log } from './log.mjs'

export const pool = new pg.Pool({ ...config.db, max: 10, connectionTimeoutMillis: 3000 })
// An idle connection can drop when the database restarts. Without this handler that crashes the process.
pool.on('error', (err) => log('warn', 'idle database connection failed', { error: err.message }))

export async function listMonitors() {
  const { rows } = await pool.query(`
    SELECT m.id, m.name, m.url, m.created_at,
           c.ok, c.status, c.latency_ms, c.error, c.checked_at,
           (SELECT round(100.0 * count(*) FILTER (WHERE ok) / nullif(count(*), 0), 2)::float
              FROM checks WHERE monitor_id = m.id AND checked_at > now() - interval '24 hours') AS uptime_24h
      FROM monitors m
      LEFT JOIN LATERAL (
        SELECT * FROM checks WHERE monitor_id = m.id ORDER BY checked_at DESC, id DESC LIMIT 1
      ) c ON true
     ORDER BY m.id`)
  return rows
}

export async function addMonitor({ name, url }) {
  // The count and the insert are one statement. Two simultaneous requests could still overshoot
  // the cap by one, which is fine: it is a guard rail, not an invariant.
  const { rows } = await pool.query(
    `INSERT INTO monitors (name, url)
     SELECT $1, $2 WHERE (SELECT count(*) FROM monitors) < $3
     RETURNING id, name, url, created_at`,
    [name, url, config.maxMonitors],
  )
  return rows[0] // undefined: the cap is reached
}

export async function removeMonitor(id) {
  return (await pool.query('DELETE FROM monitors WHERE id = $1', [id])).rowCount > 0
}

export async function recentChecks(id) {
  const { rows } = await pool.query(
    `SELECT ok, status, latency_ms, error, checked_at
       FROM checks WHERE monitor_id = $1 ORDER BY checked_at DESC, id DESC LIMIT 50`,
    [id],
  )
  return rows
}

export async function markDue(id) {
  return (await pool.query('UPDATE monitors SET next_check_at = now() WHERE id = $1', [id])).rowCount > 0
}

// Claiming moves next_check_at forward in the same statement. SKIP LOCKED lets several workers run
// side by side without checking the same URL twice.
export async function claimDue(limit) {
  const { rows } = await pool.query(
    `UPDATE monitors SET next_check_at = now() + make_interval(secs => interval_seconds)
      WHERE id IN (SELECT id FROM monitors WHERE next_check_at <= now()
                    ORDER BY next_check_at LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING id, name, url`,
    [limit],
  )
  return rows
}

export async function saveCheck(id, r) {
  // INSERT ... SELECT: if the monitor was deleted while we were checking it, insert nothing.
  await pool.query(
    `INSERT INTO checks (monitor_id, ok, status, latency_ms, error)
     SELECT id, $2, $3, $4, $5 FROM monitors WHERE id = $1`,
    [id, r.ok, r.status, r.latencyMs, r.error],
  )
}

export async function deleteOldChecks() {
  return (await pool.query("DELETE FROM checks WHERE checked_at < now() - interval '7 days'")).rowCount
}
