// Proves that the hardened stack works and resists what the insecure one allows: node check.mjs
import { spawnSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'

const project = `dc10-check-${process.pid}`
const WEB_PORT = '18100'
const env = { ...process.env, WEB_PORT, CACHE_PORT: '18101', WEB_IMAGE: `${project}-web` }
const base = `http://127.0.0.1:${WEB_PORT}`
const key = readFileSync(new URL('./secrets/signing_key.txt', import.meta.url), 'utf8').trim()
let failed = 0

function run(command, ...args) {
  const r = spawnSync(command, args, { encoding: 'utf8', cwd: import.meta.dirname, env })
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}
const docker = (...args) => run('docker', ...args)
const secure = (...args) => docker('compose', '-p', project, '-f', 'compose.yaml', ...args)
const insecure = (...args) => docker('compose', '-p', `${project}-insecure`, '-f', 'compose.insecure.yaml', ...args)
const audit = (...names) => run(process.execPath, 'audit.mjs', ...names)
function must(r) {
  if (r.code !== 0) throw new Error(r.out)
  return r
}
function check(description, ok, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${description}`)
  if (!ok) {
    failed++
    if (detail) console.log(detail.replace(/^/gm, '    '))
  }
}
const get = async (path) => (await fetch(base + path, { signal: AbortSignal.timeout(5000) })).text()

const info = docker('info', '--format', '{{.ServerVersion}}')
if (info.code !== 0) {
  console.error('✘ Docker is not reachable. Start Docker and try again.\n' + info.out)
  process.exit(1)
}

try {
  must(secure('build', '-q'))

  // The insecure stack is only created, never started: inspecting it is enough for the audit.
  must(insecure('create', '--no-build'))
  let r = audit(`${project}-insecure-web-1`, `${project}-insecure-cache-1`)
  check('the audit finds the mistakes in compose.insecure.yaml', r.code === 1 && r.out.includes('✘ cannot reach the Docker socket') && r.out.includes('SIGNING_KEY'), r.out)

  must(secure('up', '-d', '--no-build', '--wait', '--wait-timeout', '60'))
  r = audit(`${project}-web-1`, `${project}-cache-1`)
  check('the audit has no findings for compose.yaml', r.code === 0, r.out)

  const inWeb = (script) => secure('exec', '-T', 'web', 'sh', '-c', script)
  const inCache = (script) => secure('exec', '-T', 'cache', 'sh', '-c', script)

  let body = await get('/')
  check('the app works, as uid 1000, with its cache', /^visit \d+, running as uid 1000/.test(body), body)
  body = await get('/sign?message=hi')
  check('the app can use its secret', body.trim() === createHmac('sha256', key).update('hi').digest('hex'), body)

  r = inWeb('touch /app/evil.js')
  check('the root filesystem cannot be changed', r.code !== 0 && r.out.includes('Read-only file system'), r.out)
  body = await get('/scratch')
  check('/tmp can still be written', body.startsWith('wrote'), body)
  r = inWeb('cp /bin/busybox /tmp/tool && /tmp/tool id')
  check('programs dropped in /tmp cannot be started', r.code !== 0 && /Permission denied/i.test(r.out), r.out)

  r = inWeb('grep -E "CapEff|CapBnd|NoNewPrivs" /proc/self/status')
  check('no capabilities, and none can be gained', /CapEff:\s+0{16}/.test(r.out) && /CapBnd:\s+0{16}/.test(r.out) && /NoNewPrivs:\s+1/.test(r.out), r.out)
  r = secure('exec', '-T', '-u', '0', 'web', 'sh', '-c', 'mount -t tmpfs none /mnt || chown 1000 /etc/passwd')
  check('even root in the container cannot mount or chown', r.code !== 0, r.out)

  r = docker('inspect', `${project}-web-1`)
  check('docker inspect does not show the secret', r.code === 0 && !r.out.includes(key))
  body = await get('/file?path=/proc/self/environ')
  check('reading the environment does not leak the secret', body.includes('SIGNING_KEY_FILE') && !body.includes(key), body)
  body = await get('/file?path=/run/secrets/signing_key')
  check('(but the app itself can read its secret, so the bug still matters)', body.trim() === key, body)
  r = inWeb('ls /var/run/docker.sock')
  check('there is no Docker socket', r.code !== 0, r.out)

  r = inCache('ip route')
  check('the cache has no route to the outside', r.code === 0 && !r.out.includes('default'), r.out)
  r = docker('run', '--rm', '--network', `${project}_front`, `${project}-web`, 'node', '-e', "require('dns').lookup('cache', (e) => console.log(e ? e.code : 'found'))")
  check('a container on the front network cannot find the cache', /ENOTFOUND|EAI_AGAIN/.test(r.out), r.out)

  r = inWeb('for i in $(seq 1 150); do sleep 1 & done')
  check('a fork loop hits the process limit', r.out.includes("can't fork"), r.out)
} catch (error) {
  check('lab ran without unexpected errors', false, error.message)
} finally {
  insecure('down', '-v', '--timeout', '1')
  secure('down', '-v', '--timeout', '3')
  docker('rmi', '-f', `${project}-web`)
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
