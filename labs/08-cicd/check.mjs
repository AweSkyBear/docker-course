// Runs the whole pipeline in a temporary copy of this folder and checks every claim of the lab. Usage: node check.mjs
import { spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const id = `dc08-check-${process.pid}`
const API_PORT = process.env.API_PORT ?? '18081'
const REGISTRY_PORT = process.env.REGISTRY_PORT ?? '18082'
const env = { ...process.env, DC08_PREFIX: id, API_PORT, REGISTRY_PORT }
let failed = 0

function check(name, ok, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? ` (${detail})` : ''}`)
}
if (spawnSync('docker', ['info']).status !== 0) {
  console.error('✘ Docker is not reachable. Start Docker Desktop (or the docker service) and try again.')
  process.exit(1)
}

const tmp = mkdtempSync(join(tmpdir(), 'dc08-'))
const pipeline = (...args) => {
  const r = spawnSync(process.execPath, ['pipeline.mjs', ...args], { cwd: tmp, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` }
}
const must = (name, r) => {
  check(name, r.ok)
  if (!r.ok) throw new Error(r.out.slice(-3000))
}
// A redeploy replaces the container, so never reuse a kept-alive connection to the old one.
const fresh = { headers: { connection: 'close' } }
const live = async () => (await (await fetch(`http://127.0.0.1:${API_PORT}/version`, fresh)).json()).revision
const releases = () => JSON.parse(readFileSync(join(tmp, '.deploy', 'releases.json'), 'utf8'))
const edit = (file, from, to) => {
  const path = join(tmp, file)
  writeFileSync(path, readFileSync(path, 'utf8').replace(from, to))
}

try {
  cpSync(import.meta.dirname, tmp, { recursive: true, filter: (p) => !['node_modules', '.deploy'].includes(basename(p)) })

  // A unique comment, so that an earlier check cannot leave the unit test step in the build cache.
  const unitTest = join(tmp, 'test', 'unit', readdirSync(join(tmp, 'test', 'unit'))[0])
  appendFileSync(unitTest, `\n// ${id}\n`)

  const first = pipeline('ship', '1.0.0')
  must('1.0.0: tested, built, pushed and deployed', first)
  check('unit and integration tests really ran', /pass 3/.test(first.out) && /pass 5/.test(first.out))
  const v1 = releases()[0]
  check('the running container is the image that was pushed', (await live()) === v1.revision, `sha-${v1.revision}`)

  const base = `http://127.0.0.1:${API_PORT}`
  await fetch(`${base}/orders`, { ...fresh, method: 'POST', body: JSON.stringify({ customer: 'ada', items: [{ quantity: 1, unitCents: 500 }] }) })

  edit('src/app.mjs', "'not found'", "'no such route'")
  must('1.1.0: a source change is deployed', pipeline('ship', '1.1.0', '--skip-tests'))
  const v2 = releases()[1]
  check('it has a new digest and a new revision', v2.digest !== v1.digest && (await live()) === v2.revision)

  const bad = pipeline('ship', '1.2.0', '--skip-tests', '--break')
  check('1.2.0: a release that never becomes healthy is refused', !bad.ok && /automatic rollback to 1\.1\.0/.test(bad.out))
  check('1.1.0 is running again', (await live()) === v2.revision && releases().length === 2)

  must('manual rollback to 1.0.0', pipeline('rollback'))
  check('the old image is back, without a build', (await live()) === v1.revision)
  check('data survived all deployments', (await (await fetch(`${base}/orders`, fresh)).json()).length === 1)

  edit('src/price.mjs', '0.9', '0.8')
  const red = pipeline('test')
  check('a wrong discount fails the pipeline in the unit tests', !red.ok)
} catch (e) {
  failed++
  console.error(`✘ ${e.message}`)
} finally {
  pipeline('down')
  rmSync(tmp, { recursive: true, force: true })
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
