// Verifies the reference solution: cache behaviour, configuration, and a push/pull round trip.
// Run: node check.mjs   (Node 24, Docker running). Uses dc02-check-* names only.
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const PORT = 18021
const REGISTRY_PORT = 18022
const IMAGE = 'dc02-check-quotes'
const REMOTE = `localhost:${REGISTRY_PORT}/${IMAGE}`
const app = 'dc02-check-app'
const registry = 'dc02-check-registry'
const images = [`${IMAGE}:naive`, `${IMAGE}:1.0.0`, `${IMAGE}:strict`, `${REMOTE}:1.0.0`]
let failures = 0

function docker(...args) {
  const r = spawnSync('docker', args, { encoding: 'utf8' })
  return { code: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
function check(ok, description, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${description}`)
  if (!ok) {
    failures++
    if (detail) console.log(`    ${detail.split('\n').slice(-15).join('\n    ')}`)
  }
}
function must(r, what) {
  if (r.code !== 0) throw new Error(`${what} failed: ${r.err || r.out}`)
  return r
}
async function until(probe, ms = 20_000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const value = await probe()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return null
}
const api = (path, options) =>
  fetch(`http://127.0.0.1:${PORT}/api/${path}`, { headers: { connection: 'close' }, ...options })
    .then((r) => r.json())
    .catch(() => null)

if (docker('info').code !== 0) {
  console.error('✘ Cannot reach the Docker engine. Start Docker and check with: docker info')
  process.exit(1)
}

// Work on a copy, so that the edits below never touch your files.
const context = mkdtempSync(join(tmpdir(), 'dc02-check-'))
const own = new Set(['Dockerfile', '.dockerignore'])
cpSync(import.meta.dirname, context, { recursive: true, filter: (src) => !own.has(basename(src)) || src.includes('solution') })

function build(file, tag, ...args) {
  return must(docker('build', '--progress=plain', '-f', join(context, 'solution', file), '-t', `${IMAGE}:${tag}`, ...args, context), `build ${tag}`)
}
// In plain progress output, a cached step is "#8 [4/5] RUN ..." followed by "#8 CACHED".
function installWasCached({ err }) {
  const id = err.match(/^(#\d+) \[.*RUN node tools\/install\.mjs/m)?.[1]
  if (!id) throw new Error('install step not found in the build output')
  return new RegExp(`^${id} CACHED`, 'm').test(err)
}
const editCode = () => appendFileSync(join(context, 'server.mjs'), `\n// edited ${Date.now()}\n`)

function start(tag, ...flags) {
  docker('rm', '-f', app)
  return must(docker('run', '-d', '--name', app, '-p', `127.0.0.1:${PORT}:3000`, ...flags, tag), `run ${tag}`)
}

try {
  build('Dockerfile.naive', 'naive')
  editCode()
  check(!installWasCached(build('Dockerfile.naive', 'naive')), 'naive: a code edit repeats the slow install')

  build('Dockerfile', '1.0.0', '--build-arg', 'APP_VERSION=1.0.0')
  editCode()
  check(installWasCached(build('Dockerfile', '1.0.0', '--build-arg', 'APP_VERSION=1.0.0')), 'solution: after a code edit the install comes from the cache')

  const files = docker('run', '--rm', `${IMAGE}:1.0.0`, 'ls', '-A').out.split('\n')
  check(files.includes('server.mjs') && !files.includes('private-notes.txt'), '.dockerignore keeps private-notes.txt out of the image', files.join(' '))

  start(`${IMAGE}:1.0.0`)
  const defaults = await until(() => api('info'))
  check(defaults?.title === 'Quote board' && defaults.version === '1.0.0', 'defaults apply, and the build argument set the version', JSON.stringify(defaults))

  await api('quotes', { method: 'POST', body: JSON.stringify({ text: 'temporary' }) })
  check((await api('quotes'))?.length === 4, 'a quote can be added')

  start(`${IMAGE}:1.0.0`, '-e', 'BOARD_TITLE=Team wisdom')
  const configured = await until(() => api('info'))
  check(configured?.title === 'Team wisdom', 'the same image takes another title from the environment', JSON.stringify(configured))
  check((await api('quotes'))?.length === 3, 'the added quote is gone in the new container')

  must(docker('stop', app), 'stop')
  check(docker('inspect', '--format', '{{.State.ExitCode}}', app).out === '0', 'the server stops cleanly with exit code 0')

  must(docker('build', '--build-arg', `BASE=${IMAGE}:1.0.0`, '-t', `${IMAGE}:strict`, '-f', join(context, 'solution', 'Dockerfile.entrypoint'), join(context, 'solution')), 'build strict')
  const refused = docker('run', '--rm', `${IMAGE}:strict`)
  check(refused.code === 1 && refused.err.includes('BOARD_TITLE is required'), 'the entrypoint script refuses to start without a title', refused.err)
  const pid1 = docker('run', '--rm', '-e', 'BOARD_TITLE=x', `${IMAGE}:strict`, 'node', '-p', 'process.pid')
  check(pid1.out === '1', 'exec makes the command process 1', pid1.out + pid1.err)

  docker('rm', '-f', '-v', registry)
  must(docker('run', '-d', '--name', registry, '-p', `127.0.0.1:${REGISTRY_PORT}:5000`, 'registry:3'), 'registry')
  await until(() => fetch(`http://127.0.0.1:${REGISTRY_PORT}/v2/`).then((r) => r.ok).catch(() => false))
  must(docker('tag', `${IMAGE}:1.0.0`, `${REMOTE}:1.0.0`), 'tag')
  const digest = must(docker('push', `${REMOTE}:1.0.0`), 'push').out.match(/digest: (sha256:[0-9a-f]{64})/)?.[1]
  check(digest, 'push to the local registry reports a digest')
  const list = await fetch(`http://127.0.0.1:${REGISTRY_PORT}/v2/${IMAGE}/tags/list`).then((r) => r.json())
  check(list.tags?.includes('1.0.0'), 'the registry lists the tag', JSON.stringify(list))

  docker('rm', '-f', app)
  must(docker('image', 'rm', `${REMOTE}:1.0.0`), 'image rm')
  images.push(`${REMOTE}@${digest}`)
  start(`${REMOTE}@${digest}`)
  check((await until(() => api('info')))?.version === '1.0.0', 'the image runs when pulled back by digest')
} catch (error) {
  check(false, error.message)
} finally {
  docker('rm', '-f', '-v', app, registry)
  for (const image of images) docker('image', 'rm', '-f', image)
  rmSync(context, { recursive: true, force: true })
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
