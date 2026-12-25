import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { createApp } from '../../src/app.mjs'
import { migrate } from '../../src/migrate.mjs'

const adminUrl = process.env.DATABASE_URL
if (!adminUrl) throw new Error('DATABASE_URL is not set. Run these tests with compose.test.yaml.')

// Every test file gets its own freshly migrated database, so files can run in parallel and in any order.
export async function startApp() {
  const name = `test_${randomBytes(6).toString('hex')}`
  const admin = new pg.Client({ connectionString: adminUrl })
  await admin.connect()
  await admin.query(`CREATE DATABASE ${name}`)

  const url = new URL(adminUrl)
  url.pathname = `/${name}`
  await migrate(url.href)

  const pool = new pg.Pool({ connectionString: url.href })
  const server = createApp(pool)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))

  return {
    base: `http://127.0.0.1:${server.address().port}`,
    url: url.href,
    pool,
    async stop() {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
      await pool.end()
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`)
      await admin.end()
    },
  }
}
