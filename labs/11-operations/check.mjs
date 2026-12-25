// Proves that every broken case fails the way the lab describes, and that every fix works.
// Usage: node check.mjs            (all cases)
//        node check.mjs 4 7        (only these cases)
import { spawnSync } from 'node:child_process'
import { get } from 'node:http'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
let failures = 0

function docker(args, env = {}) {
  const r = spawnSync('docker', args, { encoding: 'utf8', env: { ...process.env, ...env } })
  if (r.error) throw r.error
  return { code: r.status, out: (r.stdout + r.stderr).trim() }
}

function ok(pass, description, detail = '') {
  console.log(`  ${pass ? '✔' : '✘'} ${description}`)
  if (!pass) {
    failures++
    if (detail) console.log(String(detail).replace(/^/gm, '      '))
  }
}

async function until(fn, ms = 30_000) {
  const deadline = Date.now() + ms
  let last
  do {
    last = await fn()
    if (last) return last
    await sleep(300)
  } while (Date.now() < deadline)
  return last
}

// Resolves to { status, body }, or undefined when there is no HTTP answer.
function http(port) {
  return new Promise((resolve) => {
    const req = get({ host: '127.0.0.1', port, agent: false, timeout: 3000 }, (res) => {
      let body = ''
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode, body }))
      res.on('error', () => resolve(undefined))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(undefined))
  })
}

const cases = [
  {
    n: 1,
    dir: '1-vanishes',
    async broken(c) {
      const s = await until(() => c.exited('web'))
      ok(s?.ExitCode === 0, 'broken: container exits with code 0', JSON.stringify(s))
    },
  },
  {
    n: 2,
    dir: '2-unreachable',
    async broken(c) {
      const log = await until(() => c.logs('web').includes('listening on http://127.0.0.1:3000'))
      ok(log, 'broken: app says it is listening, on 127.0.0.1', c.logs('web'))
      ok(c.state('web')?.Running, 'broken: container is running')
      ok(!(await http(c.port)), 'broken: no HTTP answer on the published port')
      const inside = c.compose('exec', '-T', 'web', 'wget', '-qO-', 'http://127.0.0.1:3000/')
      ok(inside.out.includes('hello from case 2'), 'broken: the same request works inside', inside.out)
    },
  },
  {
    n: 3,
    dir: '3-lost-dependency',
    async broken(c) {
      const r = await until(() => http(c.port))
      ok(r?.status === 502, 'broken: shop answers 502', JSON.stringify(r))
      ok(/ECONNREFUSED/.test(c.logs('shop')), 'broken: shop logs ECONNREFUSED', c.logs('shop'))
    },
    expect: 'coffee',
  },
  {
    n: 4,
    dir: '4-killed',
    async broken(c) {
      const s = await until(() => c.exited('web'))
      ok(s?.ExitCode === 137, 'broken: container exits with code 137', JSON.stringify(s))
      ok(await until(() => c.state('web')?.OOMKilled, 5000), 'broken: OOMKilled is true')
      ok(!c.logs('web').includes('listening'), 'broken: the log just stops, with no error')
    },
  },
  {
    n: 5,
    dir: '5-no-visits',
    async broken(c) {
      const s = await until(() => c.exited('web'))
      ok(s?.ExitCode === 1, 'broken: container exits with code 1', JSON.stringify(s))
      ok(/EACCES: permission denied/.test(c.logs('web')), 'broken: log shows EACCES', c.logs('web'))
    },
    expect: 'visits: ',
  },
  {
    n: 6,
    dir: '6-never-ready',
    upFails: true,
    async broken(c) {
      ok(c.up.out.includes('unhealthy'), 'broken: compose up reports an unhealthy dependency', c.up.out)
      ok(c.state('api')?.Health?.Status === 'unhealthy', 'broken: api is unhealthy')
      ok((await http(c.port))?.status === 200, 'broken: yet the api answers requests')
      ok(!c.state('worker')?.Running, 'broken: worker never started')
    },
    async fixed(c) {
      ok(c.state('worker')?.Running, 'fixed: worker is running')
    },
  },
  {
    n: 7,
    dir: '7-no-such-file',
    async broken(c) {
      const s = await until(() => c.exited('web'))
      ok(s && s.ExitCode !== 0, `broken: container exits with a non-zero code (${s?.ExitCode})`)
      ok(/entrypoint\.sh: no such file or directory/.test(c.logs('web')), 'broken: log says no such file', c.logs('web'))
      const cr = c.compose('run', '--rm', '-T', '--no-deps', '--entrypoint', 'od', 'web', '-c', '/usr/local/bin/entrypoint.sh')
      ok(cr.out.includes('\\r'), 'broken: the file exists and contains carriage returns', cr.out)
    },
  },
]

async function runCase(spec) {
  const project = `dc11-check-${spec.n}`
  const port = 18110 + spec.n
  const dir = join(root, 'cases', spec.dir)
  const base = ['compose', '-p', project, '-f', join(dir, 'compose.yaml')]
  const fix = [...base, '-f', join(dir, 'compose.fix.yaml')]
  const env = { WEB_PORT: String(port) }

  const c = {
    port,
    compose: (...args) => docker([...base, ...args], env),
    logs: (service) => docker([...base, 'logs', '--no-color', '--no-log-prefix', service], env).out,
    state(service) {
      const id = docker([...base, 'ps', '-aq', service], env).out.split('\n')[0]
      if (!id) return undefined
      const r = docker(['inspect', '--format', '{{json .State}}', id])
      return r.code === 0 ? JSON.parse(r.out) : undefined
    },
    exited(service) {
      const s = c.state(service)
      return s?.Status === 'exited' ? s : undefined
    },
  }

  console.log(`\nCase ${spec.n} (${spec.dir})`)
  try {
    c.up = docker([...base, 'up', '-d', '--build'], env)
    ok((c.up.code !== 0) === Boolean(spec.upFails), `broken: compose up ${spec.upFails ? 'fails' : 'succeeds'}`, c.up.out)
    await spec.broken(c)
    docker([...base, 'down', '-v', '--timeout', '3'], env)

    const up = docker([...fix, 'up', '-d', '--build'], env)
    ok(up.code === 0, 'fixed: compose up succeeds', up.out)
    const expected = spec.expect ?? `hello from case ${spec.n}`
    const r = await until(async () => {
      const answer = await http(port)
      return answer?.status === 200 && answer.body.includes(expected) ? answer : undefined
    })
    ok(r, `fixed: GET / returns 200 with "${expected}"`, c.logs(spec.n === 6 ? 'api' : spec.n === 3 ? 'shop' : 'web'))
    await spec.fixed?.(c)
  } finally {
    docker([...fix, 'down', '-v', '--rmi', 'local', '--remove-orphans', '--timeout', '3'], env)
  }
}

try {
  if (docker(['info']).code !== 0) throw new Error('docker info failed')
} catch {
  console.error('✘ Docker is not reachable. Start Docker and try again (docker info must work).')
  process.exit(1)
}

const wanted = process.argv.slice(2).map(Number)
for (const spec of cases) {
  if (!wanted.length || wanted.includes(spec.n)) await runCase(spec)
}
console.log(failures ? `\n✘ ${failures} assertion(s) failed` : '\n✔ all cases fail and recover as described')
process.exit(failures ? 1 : 0)
