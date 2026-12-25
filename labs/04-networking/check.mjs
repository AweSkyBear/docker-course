// Automated check for lab 04. Needs only Node 24 and a running Docker engine: node check.mjs
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const here = import.meta.dirname
const PORT = 18041
const id = `dc04-check-${process.pid}`
const front = `${id}-frontend`
const back = `${id}-backend`
const images = { web: `${id}-web`, api: `${id}-api` }
const names = ['store', 'web', 'api', 'proxy', 'filler'].map((n) => `${id}-${n}`)
const [store, web, api, proxy, filler] = names

let failures = 0
function assert(ok, description, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${description}`)
  if (!ok) {
    failures++
    if (detail) console.log(`    ${String(detail).trim().split('\n').slice(-8).join('\n    ')}`)
  }
}

function docker(args, { allowFail = false } = {}) {
  const r = spawnSync('docker', args, { cwd: here, encoding: 'utf8' })
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  if (r.status !== 0 && !allowFail) throw new Error(`docker ${args.join(' ')} failed:\n${out}`)
  return { code: r.status, stdout: (r.stdout ?? '').trim(), out }
}
const remove = (c) => docker(['rm', '-f', '-v', c], { allowFail: true })

async function get(path, headers = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { headers, signal: AbortSignal.timeout(10_000) })
  const text = await res.text()
  let body
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  return { status: res.status, body }
}

async function waitFor(path, status, ms = 40_000) {
  const deadline = Date.now() + ms
  let last = 'no answer'
  while (Date.now() < deadline) {
    try {
      const r = await get(path)
      if (r.status === status) return r
      last = `HTTP ${r.status}`
    } catch (err) {
      last = err.message
    }
    await sleep(300)
  }
  return { status: 0, body: last }
}

const startApi = (extra = []) => {
  remove(api)
  docker(['run', '-d', '--name', api, '--network', front, '--network-alias', 'api', ...extra, images.api])
  docker(['network', 'connect', back, api])
}
const startProxy = (conf) => {
  remove(proxy)
  docker(['run', '-d', '--name', proxy, '--network', front, '-p', `127.0.0.1:${PORT}:80`,
    '-v', `${join(here, conf)}:/etc/nginx/conf.d/default.conf:ro`, 'nginx:alpine'])
}

if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  console.error('✘ Cannot reach the Docker engine. Start Docker Desktop (or dockerd) and try again.')
  process.exit(1)
}

try {
  docker(['build', '-q', '-t', images.web, 'web'])
  docker(['build', '-q', '-t', images.api, 'api'])
  docker(['network', 'create', front])
  docker(['network', 'create', '--internal', back])

  docker(['run', '-d', '--name', store, '--network', back, '--network-alias', 'store', 'redis:7-alpine'])
  docker(['run', '-d', '--name', web, '--network', front, '--network-alias', 'web', images.web])
  startApi()
  startProxy('proxy/default.conf')

  // Routing
  const home = await waitFor('/', 200)
  assert(home.status === 200 && String(home.body).includes('one door'), '/ is routed to web', home.body)
  const first = await waitFor('/api/', 200)
  const second = await get('/api/')
  assert(second.body.visits === first.body.visits + 1, '/api/ is routed to the API, which counts in the store', JSON.stringify(second.body))
  const who = await get('/api/whoami', { 'x-forwarded-for': '1.2.3.4' })
  assert(who.body.forwardedProto === 'http' && who.body.forwardedFor && who.body.forwardedFor !== '1.2.3.4', 'the proxy sets X-Forwarded-* and ignores a spoofed value', JSON.stringify(who.body))

  // Isolation
  assert(docker(['port', api], { allowFail: true }).stdout === '', 'the API publishes no host port')
  assert(docker(['exec', api, 'nc', '-z', '-w', '3', 'store', '6379'], { allowFail: true }).code === 0, 'the API can reach the store by name')
  assert(docker(['exec', proxy, 'nslookup', 'store'], { allowFail: true }).code !== 0, 'the proxy cannot resolve the store')
  const ip = docker(['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', store]).stdout
  assert(/^\d+\./.test(ip) && docker(['exec', proxy, 'nc', '-z', '-w', '3', ip, '6379'], { allowFail: true }).code !== 0, `the proxy cannot reach the store by IP (${ip}) either`)

  // Puzzle A: the proxy points at its own loopback address
  startProxy('broken/default.conf')
  await waitFor('/', 200)
  assert((await waitFor('/api/', 502)).status === 502, 'puzzle A reproduces: 502 from the broken proxy config')
  assert(docker(['logs', proxy]).out.includes('connect() failed (111'), 'puzzle A: nginx logs the refused connection')

  // Puzzle B: the API listens on loopback only
  startApi(['--env-file', join('broken', 'api.env')])
  startProxy('proxy/default.conf')
  await waitFor('/', 200)
  assert((await waitFor('/api/', 502)).status === 502, 'puzzle B reproduces: 502 when the API binds 127.0.0.1')
  startApi()
  docker(['restart', proxy])
  assert((await waitFor('/api/', 200)).status === 200, 'both puzzles fixed: /api/ answers 200')

  // Re-resolving names after a recreate
  startProxy('proxy/resolver.conf')
  assert((await waitFor('/api/', 200)).status === 200, 'the resolver config routes /api/')
  remove(api)
  docker(['run', '-d', '--name', filler, '--network', front, 'alpine:3.22', 'sleep', '300']) // tends to take the freed IP address
  startApi()
  assert((await waitFor('/api/', 200)).status === 200, 'the resolver config finds a recreated API without a reload')
} catch (err) {
  assert(false, 'the check ran to the end', err.message)
} finally {
  names.forEach(remove)
  for (const n of [front, back]) docker(['network', 'rm', n], { allowFail: true })
  for (const i of Object.values(images)) docker(['rmi', '-f', i], { allowFail: true })
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
