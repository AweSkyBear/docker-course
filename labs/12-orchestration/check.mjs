// Runs the whole lab against a throwaway k3s cluster and removes it again.
//
// Usage: node check.mjs          run everything, clean up
//        node check.mjs --keep   leave the cluster running for inspection (prints how to remove it)
//
// Needs: Docker with cgroup v2 and permission for a privileged container, internet access (k3s pulls
// its pause and CoreDNS images), and about 1.5 GB of free disk. Expect about 2 minutes, plus the download.
// It uses the project name dc12-check, port 18121 and images called dc12-check-hello:v1..v3, so it never
// touches the cluster or images you made while following the lab.
import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const keep = process.argv.includes('--keep')
const project = 'dc12-check'
const port = 18121
const repo = 'dc12-check-hello'
const versions = ['v1', 'v2', 'v3']
const tar = join(tmpdir(), `dc12-check-${process.pid}.tar`)
const compose = ['compose', '-p', project, '-f', join(root, 'compose.yaml')]
const env = { ...process.env, WEB_PORT: String(port) }
let failures = 0

function docker(args, input) {
  const r = spawnSync('docker', args, { encoding: 'utf8', env, input, maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw r.error
  return { code: r.status, stdout: r.stdout.trim(), out: (r.stdout + r.stderr).trim() }
}
const kubectl = (args, input) => docker([...compose, 'exec', '-T', 'k3s', 'kubectl', ...args], input)

function ok(pass, description, detail = '') {
  console.log(`${pass ? '✔' : '✘'} ${description}`)
  if (!pass) {
    failures++
    if (detail) console.log(String(detail).replace(/^/gm, '    '))
  }
  return Boolean(pass)
}

// A step the rest of the lab depends on: stop when it fails, with diagnostics.
function must(result, description) {
  if (ok(result.code === 0, description, result.out)) return result
  throw new Error(`cannot continue after: ${description}`)
}

async function until(fn, ms) {
  const deadline = Date.now() + ms
  let last
  do {
    last = await fn()
    if (last) return last
    await sleep(500)
  } while (Date.now() < deadline)
  return last
}

// A new TCP connection per request, because a Service balances connections, not requests.
function http() {
  return new Promise((resolve) => {
    const req = get({ host: '127.0.0.1', port, agent: false, timeout: 3000 }, (res) => {
      let body = ''
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => resolve(res.statusCode === 200 ? body.trim() : undefined))
      res.on('error', () => resolve(undefined))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(undefined))
  })
}

// The learner's own manifests, with only the image name replaced.
function apply(file) {
  const yaml = readFileSync(join(root, 'k8s', file), 'utf8').replaceAll('dc12-hello:', `${repo}:`)
  return must(kubectl(['apply', '-f', '-'], yaml), `kubectl apply ${file}`)
}
const rollout = (timeout) => kubectl(['rollout', 'status', 'deployment/hello', `--timeout=${timeout}`])
const setImage = (v) => must(kubectl(['set', 'image', 'deployment/hello', `hello=${repo}:${v}`]), `set image to ${v}`)

function pods() {
  const r = kubectl(['get', 'pods', '-l', 'app=hello', '-o', 'json'])
  if (r.code !== 0) return []
  return JSON.parse(r.stdout).items.map((p) => ({
    name: p.metadata.name,
    leaving: Boolean(p.metadata.deletionTimestamp),
    image: p.spec.containers[0].image,
    ready: p.status.containerStatuses?.[0]?.ready ?? false,
    restarts: p.status.containerStatuses?.[0]?.restartCount ?? 0,
  }))
}
const readyPods = () => pods().filter((p) => p.ready && !p.leaving)

async function main() {
  for (const v of versions) {
    const args = ['build', '-q', '--provenance=false', '--build-arg', `VERSION=${v}`]
    if (v === 'v3') args.push('--build-arg', 'BROKEN=1')
    must(docker([...args, '-t', `${repo}:${v}`, join(root, 'app')]), `build ${repo}:${v}`)
  }
  must(docker(['save', '-o', tar, ...versions.map((v) => `${repo}:${v}`)]), 'docker save the three images')

  must(docker([...compose, 'up', '-d', '--wait', '--wait-timeout', '240']), 'k3s starts and its node is Ready')
  must(docker([...compose, 'cp', tar, 'k3s:/tmp/images.tar']), 'copy the archive into the node')
  must(
    docker([...compose, 'exec', '-T', 'k3s', 'ctr', 'images', 'import', '/tmp/images.tar']),
    'import the images into the containerd of the node',
  )

  for (const file of ['config.yaml', 'deployment.yaml', 'service.yaml']) apply(file)
  must(rollout('180s'), 'v1 rolls out')
  ok(readyPods().length === 3, '3 ready pods')
  const first = await until(http, 30_000)
  ok(/^hello from hello-\S+ running v1$/.test(first ?? ''), 'the NodePort answers on the host', first)

  const seen = new Set()
  for (let i = 0; i < 30; i++) seen.add(await http())
  seen.delete(undefined)
  ok(seen.size > 1, `the Service spreads connections over pods (${seen.size} seen)`)

  must(kubectl(['scale', 'deployment/hello', '--replicas=5']), 'scale to 5')
  ok(await until(() => readyPods().length === 5, 60_000), '5 ready pods')
  must(kubectl(['scale', 'deployment/hello', '--replicas=3']), 'scale back to 3')
  ok(await until(() => pods().length === 3, 60_000), '3 pods left')

  const victim = readyPods()[0]?.name
  must(kubectl(['delete', 'pod', victim]), `delete pod ${victim}`)
  ok(
    await until(() => readyPods().length === 3 && !pods().some((p) => p.name === victim), 60_000),
    'a replacement pod with a new name is ready',
  )

  // Rolling update while a client keeps calling.
  let sent = 0
  let failed = 0
  let updating = true
  const client = (async () => {
    while (updating) {
      sent++
      if (!(await http())) failed++
      await sleep(50)
    }
  })()
  setImage('v2')
  const v2Ready = await until(() => {
    const p = pods()
    return p.length === 3 && p.every((x) => x.ready && x.image.endsWith(':v2'))
  }, 120_000)
  updating = false
  await client
  ok(v2Ready, 'v2 has replaced v1 completely')
  ok((await http())?.endsWith('running v2'), 'the Service answers with v2')
  // spawnSync blocks the client loop while kubectl runs, so this is a sample, not a load test.
  ok(sent > 0 && failed === 0, `no failed request during the update (${sent} sent, ${failed} failed)`)

  setImage('v3')
  ok(rollout('25s').code !== 0, 'the v3 rollout does not complete')
  ok(readyPods().filter((p) => p.image.endsWith(':v2')).length === 3, 'all 3 v2 pods are still serving')
  ok(pods().some((p) => p.image.endsWith(':v3') && !p.ready), 'one v3 pod is stuck, not ready')
  ok((await http())?.endsWith('running v2'), 'users still get v2')

  must(kubectl(['rollout', 'undo', 'deployment/hello']), 'rollout undo')
  must(rollout('60s'), 'the undo completes')
  ok(await until(() => pods().length === 3 && pods().every((p) => p.image.endsWith(':v2')), 60_000), 'only v2 pods remain')
}

try {
  if (docker(['info']).code !== 0) throw new Error('docker info failed')
} catch {
  console.error('✘ Docker is not reachable. Start Docker and try again (docker info must work).')
  process.exit(1)
}

try {
  await main()
} catch (err) {
  failures++
  console.error(`\n✘ ${err.message}`)
  console.error('--- docker compose ps\n' + docker([...compose, 'ps', '-a']).out)
  console.error('--- pods\n' + kubectl(['get', 'pods', '-A', '-o', 'wide']).out)
  console.error('--- last events\n' + kubectl(['get', 'events', '--sort-by=.lastTimestamp']).out.split('\n').slice(-15).join('\n'))
  console.error('--- k3s log\n' + docker([...compose, 'logs', '--tail', '25', 'k3s']).out)
} finally {
  rmSync(tar, { force: true })
  if (keep) {
    console.log(`\nKept. Remove with: docker compose -p ${project} down -v`)
    console.log(`              and: docker rmi ${versions.map((v) => `${repo}:${v}`).join(' ')}`)
  } else {
    docker([...compose, 'down', '-v', '--timeout', '5'])
    docker(['rmi', ...versions.map((v) => `${repo}:${v}`)])
  }
}

console.log(failures ? `\n✘ ${failures} problem(s)` : '\n✔ lab 12 works as described (the k3s image was left in place)')
process.exit(failures ? 1 : 0)
