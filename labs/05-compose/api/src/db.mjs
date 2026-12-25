// One connection pool. Host, user, password and database come from the PG* environment variables.
import pg from 'pg'

export const pool = new pg.Pool({ max: 5, connectionTimeoutMillis: 3000 })

// Without this listener, losing an idle connection (a database restart) would crash the process.
pool.on('error', (err) => console.error(`idle connection lost: ${err.message}`))
