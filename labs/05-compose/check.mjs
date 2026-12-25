// Automated check for lab 05. Needs only Node 24 and a running Docker engine: node check.mjs
import { spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const here = import.meta.dirname
const project = `dc05-check-${process.pid}`
const WEB_PORT = '18051'
// Shell variables win over a learner's .env file, so the check does not depend on one.
const env = {
  ...process.env,
  WEB_PORT,
  ADMINER_PORT: '18052',
  DB_PORT: '18053',
  DEBUG_PORT: '18054',
  GREETING: 'Hello from the check',
  DB_PASSWORD: 'check-only',
  COMPOSE_PROFILES: '',
}

let failures = 0
function assert(ok, description, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${description}`)
  if (!ok) {
    failures++
    if (detail) console.log(`    ${String(detail).trim().split('\n').slice(-12).join('\n    ')}`)
  }
}

const BASE = ['-f', 'compose.yaml']
const DEV = [...BASE, '-f', 'compose.override.yaml']

function compose(args, { files = BASE, allowFail = false } = {}) {
  const r = spawnSync('docker', ['compose', '-p', project, ...files, ...args], { cwd: here, encoding: 'utf8', env })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  if (r.status !== 0 && !allowFail) throw new Error(`docker compose ${args.join(' ')} failed:\n${out}`)
  return { code: r.status, stdout: (r.stdout ?? '').trim(), out }
}

async function call(path, options = {}) {
  const res = await fetch(`http://127.0.0.1:${WEB_PORT}${path}`, { headers: { connection: 'close' }, signal: AbortSignal.timeout(10_000), ...options })
  const text = await res.text()
  return { status: res.status, text, json: () => JSON.parse(text) }
}

async function until(description, probe, ms = 40_000) {
  const deadline = Date.now() + ms
  let last
  while (Date.now() < deadline) {
    try {
      if (await probe()) return true
      last = 'condition not met'
    } catch (err) {
      last = err.message
    }
    await sleep(400)
  }
  throw new Error(`timed out waiting for ${description} (last: ${last})`)
}

const entries = async () => (await call('/api/entries')).json().entries

if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  console.error('✘ Cannot reach the Docker engine. Start Docker Desktop (or dockerd) and try again.')
  process.exit(1)
}

try {
  // compose.yaml alone: health-gated startup
  compose(['up', '-d', '--build', '--wait', '--wait-timeout', '180'])
  assert(true, 'up --wait returns once every service is healthy')
  assert(compose(['logs', '--no-log-prefix', 'migrate']).out.includes('migrations done (2 applied)'), 'migrate applied both migrations')
  assert(/^migrate\s+0$/m.test(compose(['ps', '-a', '--format', '{{.Service}} {{.ExitCode}}', 'migrate']).stdout), 'migrate exited with code 0')
  assert(!/adminer|seed/.test(compose(['ps', '-a', '--services']).stdout), 'services behind a profile are not started')

  assert((await call('/')).text.includes('Guestbook'), 'web serves the page')
  const info = (await call('/api/info')).json()
  assert(info.greeting === 'Hello from the check', 'GREETING is interpolated from the environment', JSON.stringify(info))
  assert((await call('/api/info')).json().visits === info.visits + 1, 'Redis counts page views')
  const post = await call('/api/entries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ author: 'Check', message: 'I was here' }) })
  assert(post.status === 201 && (await entries()).length === 1, 'an entry can be written and read', post.text)
  assert((await call('/api/entries', { method: 'POST', body: '{}' })).status === 400, 'an invalid entry is rejected')

  // One-off seed, then persistence across down/up
  assert(compose(['run', '--rm', 'seed']).out.includes('nothing to do'), 'seed leaves existing entries alone')
  compose(['down'])
  compose(['up', '-d', '--wait', '--wait-timeout', '120'])
  assert((await entries()).some((e) => e.author === 'Check'), 'entries survive down and up, because the volume is kept')

  // The counter is optional, the database is not
  compose(['stop', 'redis'])
  assert((await call('/api/info')).json().visits === null, 'the guestbook works without Redis')
  compose(['stop', 'db'])
  assert((await call('/api/entries')).status === 503, 'without the database the API answers 503 instead of crashing')
  compose(['start', 'db'])
  await until('the API to reconnect', async () => (await call('/api/entries')).status === 200)
  assert(true, 'the API reconnects after a database restart')

  // The override file adds the development settings
  const dev = JSON.parse(compose(['config', '--format', 'json'], { files: DEV }).stdout)
  assert(dev.services.api.command.includes('--watch') && dev.services.api.develop.watch.length === 2, 'the override switches the API to node --watch')
  compose(['up', '-d', '--wait', '--wait-timeout', '120'], { files: DEV })
  assert((await call('/api/entries')).status === 200, 'the development stack is healthy')
  assert(Array.isArray(await (await fetch('http://127.0.0.1:18054/json/list')).json()), 'the debugger port answers')
} catch (err) {
  assert(false, 'the check ran to the end', err.message)
  console.log(compose(['logs', '--tail', '15'], { allowFail: true }).out)
} finally {
  compose(['--profile', '*', 'down', '-v', '--rmi', 'local', '--remove-orphans', '--timeout', '3'], { files: DEV, allowFail: true })
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
