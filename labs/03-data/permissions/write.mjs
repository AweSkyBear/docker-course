// Appends one line to /data/visits.txt and prints how many lines there are.
import { appendFileSync, readFileSync } from 'node:fs'

const file = '/data/visits.txt'

try {
  appendFileSync(file, `${new Date().toISOString()}\n`)
  const lines = readFileSync(file, 'utf8').trim().split('\n').length
  console.log(`uid ${process.getuid()} wrote ${file}: ${lines} line(s)`)
} catch (err) {
  console.error(`uid ${process.getuid()} cannot write ${file}: ${err.code}`)
  process.exit(1)
}
