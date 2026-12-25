import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import pg from 'pg'

const dir = join(import.meta.dirname, '..', 'migrations')

// Applies the .sql files that this database has not seen yet, in order, inside one transaction.
export async function migrate(connectionString) {
  const client = new pg.Client({ connectionString })
  await client.connect()
  try {
    await client.query('BEGIN')
    // Two instances starting at once must not migrate at the same time.
    await client.query('SELECT pg_advisory_xact_lock(8008)')
    await client.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)')
    const done = new Set((await client.query('SELECT name FROM migrations')).rows.map((r) => r.name))
    const todo = (await readdir(dir)).filter((f) => f.endsWith('.sql') && !done.has(f)).sort()
    for (const name of todo) {
      await client.query(await readFile(join(dir, name), 'utf8'))
      await client.query('INSERT INTO migrations (name) VALUES ($1)', [name])
    }
    await client.query('COMMIT')
    return todo
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    await client.end()
  }
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const applied = await migrate(process.env.DATABASE_URL)
  console.log(applied.length ? `applied ${applied.join(', ')}` : 'nothing to migrate')
}
