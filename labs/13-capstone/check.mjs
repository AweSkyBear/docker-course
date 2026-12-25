// Proves the reference solution works, in its production form: node check.mjs
// Builds both images, starts compose.yaml + compose.prod.yaml under a throwaway project name, tests
// behaviour and hardening, does a backup and restore, then removes everything it created.
//
// CI can test images that already exist: DOCKYARD_SKIP_BUILD=1 REGISTRY=ghcr.io/you TAG=<sha> node check.mjs
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const skipBuild = process.env.DOCKYARD_SKIP_BUILD === '1'
const REGISTRY = skipBuild ? process.env.REGISTRY : 'dc13-check'
const TAG = skipBuild ? process.env.TAG : 'check'
const project = 'dc13-check'
const port = process.env.CHECK_PORT || '18131'
const base = `http://127.0.0.1:${port}`
const token = 'check-only-fake-admin-token'
const secretsDir = join(dir, 'secrets', 'check')

const env = {
  ...process.env,
  REGISTRY,
  TAG,
  WEB_PORT: port,
  BIND_ADDR: '127.0.0.1',
  POSTGRES_IMAGE: 'postgres:17-alpine',
  REDIS_IMAGE: 'redis:7-alpine',
  ALLOWED_PRIVATE_TARGETS: 'api:3000', // lets the check work offline
  DB_PASSWORD_FILE: join(secretsDir, 'db_password.txt'),
  ADMIN_TOKEN_FILE: join(secretsDir, 'admin_token.txt'),
}

let failures = 0
function ok(condition, what, detail = '') {
  if (!condition) failures++
  console.log(`${condition ? '✔' : '✘'} ${what}${condition || !detail ? '' : `\n    got: ${detail}`}`)
}

function docker(args, options = {}) {
  const r = spawnSync('docker', args, { cwd: dir, env, maxBuffer: 64 * 1024 * 1024, ...options })
  const text = (b) => (b ? b.toString('utf8') : '')
  return { code: r.status, stdout: text(r.stdout).trim(), stderr: text(r.stderr).trim(), raw: r.stdout }
}
const compose = (args, options) =>
  docker(['compose', '--env-file', '.env.prod.example', '-p', project, '-f', 'compose.yaml', '-f', 'compose.prod.yaml', ...args], options)

function must(result, what) {
  ok(result.code === 0, what, result.stderr.split('\n').slice(-15).join('\n    '))
  if (result.code !== 0) throw new Error(`${what}: cannot continue`)
  return result
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 20_000) {
  const deadline = Date.now() + ms
  let last
  do {
    try {
      last = await fn()
      if (last) return last
    } catch {
      // not ready yet
    }
    await sleep(300)
  } while (Date.now() < deadline)
  return last
}

async function api(method, path, body, headers = { authorization: `Bearer ${token}` }) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    // not JSON
  }
  return { status: res.status, headers: res.headers, json, text }
}
const inspect = (service, format) =>
  docker(['inspect', '--format', format, `${project}-${service}-1`]).stdout
const monitors = async () => (await api('GET', '/api/monitors')).json?.monitors ?? []

if (docker(['info']).code !== 0) {
  console.error('✘ Docker is not reachable. Start Docker Desktop (or the docker service) and try again.')
  process.exit(1)
}

try {
  mkdirSync(secretsDir, { recursive: true })
  // 0444: compose bind-mounts secret files, so the container user (UID 1000) must be able to read them.
  writeFileSync(env.DB_PASSWORD_FILE, 'check-only-fake-password\n', { mode: 0o444 })
  writeFileSync(env.ADMIN_TOKEN_FILE, token + '\n', { mode: 0o444 })
  compose(['down', '-v', '--remove-orphans'])

  // M1: images
  if (!skipBuild) {
    must(docker(['buildx', 'bake', 'test']), 'unit tests pass inside the build (bake test)')
    must(docker(['buildx', 'bake', '--load']), 'bake builds the app and proxy images')
  }

  // M2: the stack
  must(compose(['up', '-d', '--wait', '--wait-timeout', '90']), 'the production stack starts and every health check passes')
  const page = await api('GET', '/')
  ok(page.status === 200 && page.text.includes('Dockyard'), 'the proxy serves the web UI')
  ok(page.headers.get('content-security-policy')?.includes("default-src 'self'"), 'the UI has a Content-Security-Policy')
  ok((await monitors()).length === 0, 'the proxy routes /api to the api, and the migrated database is empty')

  // The product
  const add = (url, name) => api('POST', '/api/monitors', { url, name })
  ok((await api('POST', '/api/monitors', { url: 'https://example.com' }, {})).status === 401, 'adding a URL without the admin token is refused (401)')
  const created = await add('http://api:3000/healthz', 'Dockyard itself')
  ok(created.status === 201, 'adding a URL with the token works (201)', created.text)
  const id = created.json?.id
  const up = await until(async () => (await monitors()).find((m) => m.id === id && m.ok === true))
  ok(up?.status === 200, 'the worker checks it and reports it up')
  const cached = await until(async () => (await api('GET', '/api/monitors')).headers.get('x-cache') === 'hit')
  ok(cached, 'the status list is served from the Redis cache')

  // SSRF
  for (const url of ['http://db:5432/', 'http://169.254.169.254/latest/meta-data/', 'http://127.0.0.1/', 'file:///etc/passwd']) {
    const r = await add(url)
    ok(r.status === 422, `the api rejects ${url}`, `${r.status} ${r.text}`)
  }

  // M5: hardening, read from the running containers
  const uid = (s) => compose(['exec', '-T', s, 'id', '-u']).stdout
  ok(uid('api') === '1000' && uid('worker') === '1000' && uid('proxy') === '101', 'api, worker and proxy run as non-root')
  for (const s of ['proxy', 'api', 'worker', 'cache']) {
    const facts = inspect(s, '{{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}}')
    ok(facts === 'true [ALL] [no-new-privileges:true]', `${s}: read-only filesystem, no capabilities, no new privileges`, facts)
  }
  ok(compose(['exec', '-T', 'api', 'touch', '/app/x']).code !== 0, 'writing to the api filesystem fails')
  const published = ['api', 'worker', 'db', 'cache'].filter((s) => inspect(s, '{{range .NetworkSettings.Ports}}{{.}}{{end}}').includes('HostPort'))
  ok(published.length === 0, 'only the proxy publishes a port', published.join())
  const apiEnv = inspect('api', '{{.Config.Env}}')
  ok(!apiEnv.includes('check-only-fake'), 'no secret value is visible in docker inspect')
  const reach = (service, host, p) =>
    compose(['exec', '-T', service, 'nc', '-z', '-w', '2', host, String(p)]).code === 0
  ok(reach('proxy', 'api', 3000), 'the proxy can reach the api')
  ok(!reach('proxy', 'db', 5432), 'the proxy cannot reach the database')
  ok(!reach('api', '1.1.1.1', 443), 'the api has no route to the internet')

  // M4: limits and logs
  const limits = inspect('api', '{{.HostConfig.Memory}} {{.HostConfig.PidsLimit}} {{index .HostConfig.LogConfig.Config "max-size"}}')
  ok(limits === '268435456 100 10m', 'memory, pids and log size are limited', limits)

  // M3: graceful shutdown, and life without Redis
  compose(['stop', 'cache'])
  ok((await monitors()).length === 1, 'the board still works while Redis is down')
  compose(['start', 'cache'])
  const t0 = Date.now()
  compose(['stop', 'api', 'worker'])
  const codes = ['api', 'worker'].map((s) => inspect(s, '{{.State.ExitCode}}')).join()
  ok(codes === '0,0' && Date.now() - t0 < 9500, 'api and worker exit cleanly on SIGTERM', `exit codes ${codes} after ${Date.now() - t0} ms`)

  // M7: backup, disaster, restore
  const dump = compose(['exec', '-T', 'db', 'pg_dump', '-U', 'dockyard', '-Fc', 'dockyard']).raw
  ok(dump?.subarray(0, 5).toString() === 'PGDMP', 'pg_dump produces a backup')
  compose(['exec', '-T', 'db', 'psql', '-U', 'dockyard', '-c', 'DROP TABLE checks, monitors, schema_migrations'])
  const restore = compose(['exec', '-T', 'db', 'pg_restore', '-U', 'dockyard', '-d', 'dockyard', '--clean', '--if-exists', '--exit-on-error'], { input: dump })
  ok(restore.code === 0, 'pg_restore accepts it', restore.stderr)
  must(compose(['up', '-d', '--wait', '--wait-timeout', '60']), 'the stack comes back')
  ok(Boolean(await until(async () => (await monitors()).some((m) => m.id === id))), 'the monitor survived the disaster')
} catch (err) {
  failures++
  console.error(`✘ ${err.message}`)
  console.error(compose(['logs', '--tail', '15', '--no-color']).stdout)
} finally {
  compose(['down', '-v', '--remove-orphans'])
  if (!skipBuild) docker(['image', 'rm', `${REGISTRY}/dockyard-app:${TAG}`, `${REGISTRY}/dockyard-proxy:${TAG}`])
  rmSync(secretsDir, { recursive: true, force: true })
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exitCode = failures ? 1 : 0
