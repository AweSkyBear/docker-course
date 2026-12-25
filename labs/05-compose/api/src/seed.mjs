// Demo entries for development. Safe to run twice: it only fills an empty table.
import { pool } from './db.mjs'

const demo = [
  ['Ada', 'First!'],
  ['Linus', 'Nice harbour you have here.'],
  ['Grace', 'Found a bug in the logbook.'],
]

try {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM entries')
  if (rows[0].n > 0) {
    console.log(`nothing to do: ${rows[0].n} entries already there`)
  } else {
    for (const entry of demo) await pool.query('INSERT INTO entries (author, message) VALUES ($1, $2)', entry)
    console.log(`seeded ${demo.length} entries`)
  }
} catch (err) {
  console.error(`seed failed: ${err.message}`)
  process.exitCode = 1
} finally {
  await pool.end()
}
