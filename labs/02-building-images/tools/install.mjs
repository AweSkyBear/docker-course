// Stands in for a slow dependency install, such as `npm ci` or `pip install`.
// It reads package.json, takes about five seconds, and writes to vendor/ (think: node_modules/).
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'

const { name } = JSON.parse(await readFile('package.json', 'utf8'))
console.log(`Installing dependencies of ${name} (pretending, this takes 5 seconds)...`)
await sleep(5000)
await mkdir('vendor', { recursive: true })
await writeFile('vendor/installed.json', JSON.stringify({ installedAt: new Date().toISOString() }))
console.log('Done.')
