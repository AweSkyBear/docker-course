// Proves the lab's claims against a real Docker engine. Usage: node check.mjs
// SKIP_NAIVE=1 leaves out the node:24-slim comparison (saves about 80 MB of download).
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const here = import.meta.dirname
const id = `dc06-check-${process.pid}`
const prod = `${id}:prod`
const naive = `${id}:naive`
const port = Number(process.env.PORT ?? 18061)
const url = `http://127.0.0.1:${port}`
const skipNaive = process.env.SKIP_NAIVE === '1'
let failed = 0

function docker(args, { allowFail = false } = {}) {
  const r = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  if (r.status !== 0 && !allowFail) throw new Error(`docker ${args.join(' ')}\n${out.slice(-3000)}`)
  return { status: r.status, out, stdout: (r.stdout ?? '').trim() }
}
function check(name, ok, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` (${detail})` : ''}`)
}
async function until(fn, ms, what) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = await fn().catch(() => undefined)
    if (v) return v
    await sleep(200)
  }
  throw new Error(`timed out waiting for ${what}`)
}
function stop(name, args = []) {
  const t = Date.now()
  docker(['stop', ...args, name])
  return { ms: Date.now() - t, exit: Number(docker(['inspect', '-f', '{{.State.ExitCode}}', name]).stdout) }
}
const size = (img) => Number(docker(['image', 'inspect', '-f', '{{.Size}}', img]).stdout)
const mb = (n) => `${Math.round(n / 1e6)} MB`

if (docker(['info'], { allowFail: true }).status !== 0) {
  console.error('✘ Docker is not reachable. Start Docker Desktop (or the docker service) and try again.')
  process.exit(1)
}

const tmp = mkdtempSync(join(tmpdir(), 'dc06-'))
try {
  // Work on a copy: the cache test edits a source file.
  cpSync(here, tmp, { recursive: true, filter: (p) => !['node_modules', 'dist'].includes(basename(p)) })

  docker(['build', '--progress=plain', '-t', prod, tmp])
  check('production image builds', true)

  appendFileSync(join(tmp, 'src', 'server.ts'), `\n// edit ${Date.now()}\n`)
  const log = docker(['build', '--progress=plain', '-t', prod, tmp]).out
  const installs = log.split('\n').filter((l) => /RUN npm ci/.test(l)).map((l) => l.match(/^#\d+/)[0])
  check(
    'a source edit does not reinstall dependencies',
    installs.length === 2 && installs.every((n) => new RegExp(`^${n} CACHED`, 'm').test(log)),
  )

  docker(['run', '-d', '--name', `${id}-prod`, '-p', `127.0.0.1:${port}:3000`, prod])
  const info = await until(async () => (await fetch(url)).json(), 20_000, 'the production container')
  check('app answers and node is PID 1', info.pid === 1)
  check('runs as a non-root user', info.uid === 1000, `uid ${info.uid}`)
  await until(
    async () => docker(['inspect', '-f', '{{.State.Health.Status}}', `${id}-prod`]).stdout === 'healthy',
    30_000,
    'healthy status',
  )
  check('health check reports healthy', true)
  const noDev = docker(['exec', `${id}-prod`, 'ls', 'node_modules/typescript'], { allowFail: true })
  check('the TypeScript compiler is not in the image', noDev.status !== 0)

  const s = stop(`${id}-prod`)
  check('stops gracefully in under 3 s with exit code 0', s.ms < 3000 && s.exit === 0, `${s.ms} ms, exit ${s.exit}`)

  if (skipNaive) {
    console.log('- naive comparison skipped (SKIP_NAIVE=1)')
  } else {
    docker(['build', '-f', join(tmp, 'Dockerfile.naive'), '-t', naive, tmp])
    check('production image is smaller than the naive one', size(prod) < size(naive), `${mb(size(prod))} vs ${mb(size(naive))}`)
    docker(['run', '-d', '--name', `${id}-naive`, '-p', `127.0.0.1:${port}:3000`, naive])
    const n = await until(async () => (await fetch(url)).json(), 20_000, 'the naive container')
    check('naive container runs as root, behind a shell', n.uid === 0 && n.pid !== 1, `uid ${n.uid}, pid ${n.pid}`)
    const k = stop(`${id}-naive`, ['-t', '3'])
    check('naive container ignores SIGTERM and is killed', k.ms >= 2900 && k.exit === 137, `${k.ms} ms, exit ${k.exit}`)
  }
} catch (e) {
  failed++
  console.error(`✘ ${e.message}`)
} finally {
  docker(['rm', '-f', `${id}-prod`, `${id}-naive`], { allowFail: true })
  docker(['image', 'rm', '-f', prod, naive], { allowFail: true })
  rmSync(tmp, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
