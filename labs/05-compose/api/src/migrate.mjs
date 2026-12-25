// Applies migrations/*.sql in name order, each one once. Exits 0 on success, 1 on failure.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pool } from './db.mjs'

const dir = join(import.meta.dirname, '..', 'migrations')
const client = await pool.connect()

try {
  // Only one migrator at a time, even if somebody starts two.
  await client.query('SELECT pg_advisory_lock(5005)')
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
  const { rows } = await client.query('SELECT name FROM schema_migrations')
  const done = new Set(rows.map((r) => r.name))
  let applied = 0
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue
    await client.query('BEGIN')
    await client.query(readFileSync(join(dir, name), 'utf8'))
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name])
    await client.query('COMMIT')
    console.log(`applied ${name}`)
    applied++
  }
  console.log(`migrations done (${applied} applied)`)
} catch (err) {
  await client.query('ROLLBACK').catch(() => {})
  console.error(`migration failed: ${err.message}`)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
