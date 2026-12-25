// Applies migrations/*.sql in name order, once each. Safe to run on every deploy.
import { readdir, readFile } from 'node:fs/promises'
import { pool } from './db.mjs'
import { log } from './log.mjs'

const dir = new URL('../migrations/', import.meta.url)
let client
try {
  client = await pool.connect()
  await client.query('SELECT pg_advisory_lock(4213)') // two deploys at once: the second one waits
  await client.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  )
  const done = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name))
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  let applied = 0
  for (const file of files) {
    if (done.has(file)) continue
    await client.query('BEGIN')
    await client.query(await readFile(new URL(file, dir), 'utf8'))
    await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file])
    await client.query('COMMIT')
    applied++
    log('info', 'migration applied', { file })
  }
  log('info', 'migrations up to date', { applied, total: files.length })
} catch (err) {
  // An uncommitted transaction rolls back when the connection closes.
  log('error', 'migration failed', { error: err.message || err.code })
  process.exitCode = 1
} finally {
  client?.release(true)
  await pool.end()
}
