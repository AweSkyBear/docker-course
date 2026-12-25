import pg from 'pg'
import { createApp } from './app.mjs'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 2000 })
pool.on('error', (e) => console.error('idle connection lost:', e.message))

const port = Number(process.env.PORT ?? 3000)
const server = createApp(pool).listen(port, () => console.log(`orders-api ${process.env.REVISION ?? 'dev'} on ${port}`))

function shutdown(signal) {
  console.log(`${signal} received, draining`)
  server.close(async () => {
    await pool.end()
    process.exit(0)
  })
  server.closeIdleConnections()
  setTimeout(() => process.exit(1), 8000).unref()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
