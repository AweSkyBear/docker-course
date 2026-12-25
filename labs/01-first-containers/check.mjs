// Verifies the lab: every behaviour the steps rely on, using dc01-check-* containers only.
// Run: node check.mjs   (Node 24, Docker running)
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const NGINX = 'nginx:alpine'
const ALPINE = 'alpine:3.22'
const POSTGRES = 'postgres:17-alpine'
const REDIS = 'redis:7-alpine'
const PORT = 18011
const PAGE = '/usr/share/nginx/html/index.html'
const page = join(import.meta.dirname, 'page', 'index.html')

const created = []
let failures = 0

function docker(...args) {
  const r = spawnSync('docker', args, { encoding: 'utf8' })
  return { code: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
function check(ok, description, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${description}`)
  if (!ok) {
    failures++
    if (detail) console.log(`    ${detail.split('\n').join('\n    ')}`)
  }
}
function must(r, what) {
  if (r.code !== 0) throw new Error(`${what} failed: ${r.err || r.out}`)
  return r
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(probe, ms = 30_000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const value = await probe()
    if (value) return value
    await sleep(250)
  }
  return null
}
// Remembers the name so that cleanup finds the container even if `docker run` fails half-way.
function name(suffix) {
  const n = `dc01-check-${suffix}`
  created.push(n)
  docker('rm', '-f', '-v', n)
  return n
}
const get = () =>
  fetch(`http://127.0.0.1:${PORT}/`, { headers: { connection: 'close' } })
    .then((r) => r.text())
    .catch(() => '')
const state = (n, field) => docker('inspect', '--format', `{{.State.${field}}}`, n).out

if (docker('info').code !== 0) {
  console.error('✘ Cannot reach the Docker engine. Start Docker and check with: docker info')
  process.exit(1)
}

try {
  // Steps 1-2: serve a page, edit it inside the container, lose the edit
  const web = name('web')
  const runWeb = () => must(docker('run', '-d', '--name', web, '-p', `127.0.0.1:${PORT}:80`, NGINX), 'nginx')
  runWeb()
  check(await until(async () => (await get()).includes('Welcome to nginx')), 'nginx answers on the published port')

  must(docker('exec', web, 'sh', '-c', `echo '<h1>Edited inside</h1>' > ${PAGE}`), 'exec')
  check((await get()).includes('Edited inside'), 'an edit made with docker exec is visible')

  must(docker('stop', web), 'stop')
  must(docker('start', web), 'start')
  check(await until(async () => (await get()).includes('Edited inside')), 'the edit survives stop and start')

  must(docker('rm', '-f', web), 'rm')
  runWeb()
  check(await until(async () => (await get()).includes('Welcome to nginx')), 'the edit is gone in a new container')

  // Step 3: copy a page in
  must(docker('cp', page, `${web}:${PAGE}`), 'cp')
  check((await get()).includes('Hello from my own page'), 'docker cp puts the lab page into the container')

  // Step 4: a throwaway shell
  const os = docker('run', '--rm', ALPINE, 'cat', '/etc/os-release')
  check(os.out.includes('Alpine Linux'), 'alpine reports its own operating system files')
  const ps = docker('run', '--rm', ALPINE, 'ps')
  check(/^\s*1 root/m.test(ps.out), 'the command runs as process 1 in the container', ps.out)

  // Step 5: services configured with environment variables
  const db = name('db')
  must(docker('run', '-d', '--name', db, '-e', 'POSTGRES_PASSWORD=not-a-real-secret', POSTGRES), 'postgres')
  const answer = await until(() => {
    // -h 127.0.0.1: the temporary server used during first-time setup does not listen on TCP
    const r = docker('exec', '-e', 'PGPASSWORD=not-a-real-secret', db, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-tAc', 'select 6 * 7')
    return r.code === 0 && r.out
  }, 45_000)
  check(answer === '42', 'postgres starts with POSTGRES_PASSWORD and answers a query', String(answer))

  const cache = name('redis')
  must(docker('run', '-d', '--name', cache, REDIS), 'redis')
  check(await until(() => docker('exec', cache, 'redis-cli', 'ping').out === 'PONG'), 'redis answers PONG')

  // Step 6: containers that exit immediately
  const nopass = name('nopass')
  must(docker('run', '-d', '--name', nopass, POSTGRES), 'postgres without password')
  await until(() => state(nopass, 'Status') === 'exited')
  const log = docker('logs', nopass)
  check(state(nopass, 'ExitCode') === '1', 'postgres without a password exits with code 1')
  check((log.out + log.err).includes('POSTGRES_PASSWORD'), 'its logs name the missing variable')

  const idle = name('idle')
  must(docker('run', '-d', '--name', idle, ALPINE), 'idle')
  await until(() => state(idle, 'Status') === 'exited')
  check(state(idle, 'ExitCode') === '0', 'alpine without a terminal exits at once with code 0')

  const missing = name('missing')
  const r = docker('run', '-d', '--name', missing, ALPINE, 'node', '--version')
  check(r.code === 127 && r.err.includes('not found'), 'a command that is not in the image gives code 127', `${r.code} ${r.err}`)
} catch (error) {
  check(false, error.message)
} finally {
  // -v also removes the anonymous volumes that the postgres and redis images create
  if (created.length) docker('rm', '-f', '-v', ...created)
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
