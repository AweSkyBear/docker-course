// Proves the lab's claims against a real Docker engine. Usage: node check.mjs
// Everything is local. The optional multi-platform step is not covered, because it downloads a second base image.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const cwd = import.meta.dirname
const id = `dc07-check-${process.pid}`
const port = Number(process.env.PORT ?? 18071)
const token = `tok_${process.pid}_not_a_real_secret`
const env = { ...process.env, REGISTRY: id, TAG: 'check', API_TOKEN: token }
const images = [`${id}/api:check`, `${id}/worker:check`, `${id}-leaky`, `${id}-safe`]
let failed = 0

function docker(args, { allowFail = false } = {}) {
  const r = spawnSync('docker', args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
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

if (docker(['info'], { allowFail: true }).status !== 0) {
  console.error('✘ Docker is not reachable. Start Docker Desktop (or the docker service) and try again.')
  process.exit(1)
}

const tmp = mkdtempSync(join(tmpdir(), 'dc07-'))
try {
  // Cache mount: fill it with a normal install, then repeat the install with the network switched off.
  docker(['build', '--no-cache-filter=deps', '--target', 'deps', '-o', 'type=cacheonly', '.'])
  const offline = docker(
    ['build', '--build-arg', `ATTEMPT=${Date.now()}`, '--target', 'offline-proof', '-o', 'type=cacheonly', '.'],
    { allowFail: true },
  )
  check('cache mount: npm ci works without network', offline.status === 0)

  // Secrets: the build argument ends up in the image history, the secret mount does not.
  docker(['build', '-f', 'Dockerfile.secrets', '--target', 'leaky', '--build-arg', 'API_TOKEN', '-t', `${id}-leaky`, '.'])
  docker(['build', '-f', 'Dockerfile.secrets', '--target', 'safe', '--secret', 'id=api_token,env=API_TOKEN', '-t', `${id}-safe`, '.'])
  const history = (img) => docker(['history', '--no-trunc', img]).out
  check('ARG secret is readable in docker history', history(`${id}-leaky`).includes(token))
  check('mounted secret is not in docker history', !history(`${id}-safe`).includes(token))
  const info = docker(['run', '--rm', `${id}-safe`, 'cat', '/info.txt']).stdout
  check('mounted secret was usable during the build', info.includes(`${token.length} characters`))
  const leftover = docker(['run', '--rm', `${id}-safe`, 'cat', '/run/secrets/api_token'], { allowFail: true })
  check('mounted secret is not in the image', leftover.status !== 0 && !leftover.out.includes(token))

  // Artefact export
  docker(['buildx', 'bake', 'artifact', '--set', `artifact.output=type=local,dest=${tmp}`, '--allow', `fs.write=${tmp}`])
  const files = ['api.mjs', 'worker.mjs'].map((f) => join(tmp, f))
  check('artefacts are exported to a folder', files.every((f) => existsSync(f) && statSync(f).size > 0))

  // Bake
  const plan = JSON.parse(docker(['buildx', 'bake', '--print']).stdout)
  check('bake plans two targets', plan.group.default.targets.join() === 'api,worker')
  docker(['buildx', 'bake', '--load'])
  docker(['run', '-d', '--name', `${id}-api`, '-p', `127.0.0.1:${port}:3000`, images[0]])
  const api = await until(async () => (await fetch(`http://127.0.0.1:${port}`)).json(), 20_000, 'the api container')
  check('api image runs', api.service === 'api', api.platform)
  docker(['run', '-d', '--name', `${id}-worker`, images[1]])
  await until(async () => docker(['logs', `${id}-worker`]).out.includes('"service":"worker"'), 20_000, 'the worker')
  check('worker image runs', true)
} catch (e) {
  failed++
  console.error(`✘ ${e.message}`)
} finally {
  docker(['rm', '-f', `${id}-api`, `${id}-worker`], { allowFail: true })
  docker(['image', 'rm', '-f', ...images], { allowFail: true })
  rmSync(tmp, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
