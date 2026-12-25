#!/usr/bin/env node
// A CI/CD pipeline you can watch on your own machine: test -> build once -> push -> deploy by digest -> roll back.
//
//   node pipeline.mjs ship 1.0.0            run everything and deploy
//   node pipeline.mjs ship 1.1.0 --break    the same with an image that never becomes ready
//   node pipeline.mjs rollback              go back to the previous release
//   node pipeline.mjs status | down
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const cwd = import.meta.dirname
const PREFIX = process.env.DC08_PREFIX ?? 'dc08' // names of the registry container, image repository and projects
const REGISTRY_PORT = process.env.REGISTRY_PORT ?? '5508'
const API_PORT = process.env.API_PORT ?? '8080'
const repo = `localhost:${REGISTRY_PORT}/${PREFIX}/orders-api`
const registry = `${PREFIX}-registry`
const testProject = `${PREFIX}-test`
const prodProject = `${PREFIX}-prod`
const stateFile = join(cwd, '.deploy', 'releases.json')

const step = (text) => console.log(`\n▶ ${text}`)

function run(args, { quiet = false, allowFail = false, env = {} } = {}) {
  const r = spawnSync('docker', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
    stdio: quiet ? 'pipe' : 'inherit',
  })
  if (r.status !== 0 && !allowFail) {
    if (quiet) console.error(r.stderr)
    throw new Error(`docker ${args.slice(0, 6).join(' ')} … failed with exit code ${r.status}`)
  }
  return { ok: r.status === 0, out: (r.stdout ?? '').trim() }
}

const releases = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : [])
function save(list) {
  mkdirSync(join(cwd, '.deploy'), { recursive: true })
  writeFileSync(stateFile, JSON.stringify(list, null, 2) + '\n')
}

// Stands in for `git rev-parse --short HEAD`, so that the lab works outside a Git repository.
function revision(extra) {
  const hash = createHash('sha256').update(extra)
  const add = (p) => {
    if (statSync(join(cwd, p)).isDirectory()) readdirSync(join(cwd, p)).sort().forEach((f) => add(`${p}/${f}`))
    else hash.update(p).update(readFileSync(join(cwd, p)))
  }
  ;['Dockerfile', 'package-lock.json', 'migrations', 'src'].forEach(add)
  return hash.digest('hex').slice(0, 7)
}

async function startRegistry() {
  if (run(['inspect', '-f', '{{.State.Running}}', registry], { quiet: true, allowFail: true }).out !== 'true') {
    run(['rm', '-f', registry], { quiet: true, allowFail: true })
    run(['run', '-d', '--name', registry, '-p', `127.0.0.1:${REGISTRY_PORT}:5000`, 'registry:3'], { quiet: true })
  }
  for (let i = 0; i < 100; i++) {
    if (await fetch(`http://localhost:${REGISTRY_PORT}/v2/`).then((r) => r.ok, () => false)) return
    await sleep(200)
  }
  throw new Error('the local registry did not start')
}

function test() {
  const compose = ['compose', '-p', testProject, '-f', 'compose.test.yaml']
  try {
    step('test: unit tests while building, integration tests against a real Postgres')
    run([...compose, 'build'])
    run([...compose, 'up', '--exit-code-from', 'tests', '--attach', 'tests'])
  } finally {
    run([...compose, 'down', '--volumes', '--rmi', 'local'], { quiet: true, allowFail: true })
  }
}

// Pushes a tag and returns the digest that the registry assigned.
function push(ref) {
  const { out } = run(['push', ref], { quiet: true })
  const digest = out.match(/digest: (sha256:[0-9a-f]{64})/)?.[1]
  if (!digest) throw new Error(`no digest in the output of docker push ${ref}`)
  return digest
}

const compose = (digest, args, options) =>
  run(['compose', '-p', prodProject, '-f', 'compose.deploy.yaml', ...args], {
    ...options,
    env: { API_IMAGE: `${repo}@${digest}`, API_PORT },
  })

function deploy(digest) {
  run(['pull', '--quiet', `${repo}@${digest}`], { quiet: true })
  return compose(digest, ['up', '-d', '--wait', '--wait-timeout', '90'], { allowFail: true }).ok
}

async function ship(version, { broken = false, skipTests = false } = {}) {
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('usage: node pipeline.mjs ship <major.minor.patch>')
  if (!skipTests) test()

  const rev = revision(broken ? 'broken' : '')
  const shaRef = `${repo}:sha-${rev}`
  step(`build: ${shaRef}`)
  run(['build', '--build-arg', `REVISION=${rev}`, '--build-arg', `SIMULATE_FAILURE=${broken ? 1 : 0}`, '-t', shaRef, '.'])

  step('push: once, tagged with the revision')
  await startRegistry()
  const digest = push(shaRef)
  console.log(`  ${digest}`)

  const list = releases()
  const previous = list.at(-1)
  step(`deploy: ${repo}@${digest.slice(0, 19)}…`)
  if (!deploy(digest)) {
    console.log('✘ the new release did not become healthy')
    if (previous) {
      step(`automatic rollback to ${previous.version}`)
      if (!deploy(previous.digest)) throw new Error('the rollback failed as well')
    }
    throw new Error(`release ${version} was not deployed`)
  }

  step(`release: tag the image that is running as ${version}`)
  run(['tag', shaRef, `${repo}:${version}`], { quiet: true })
  if (push(`${repo}:${version}`) !== digest) throw new Error('the version tag points to a different digest')
  save([...list, { version, revision: rev, digest, deployedAt: new Date().toISOString() }])
  console.log(`✔ ${version} (${rev}) is live on http://localhost:${API_PORT}/version`)
}

function rollback() {
  const list = releases()
  const target = list.at(-2)
  if (!target) throw new Error('there is no earlier release')
  step(`rollback: ${list.at(-1).version} -> ${target.version}, nothing is built`)
  if (!deploy(target.digest)) throw new Error('the rollback failed')
  save(list.slice(0, -1))
  console.log(`✔ ${target.version} (${target.revision}) is live again`)
}

function status() {
  const list = releases()
  if (!list.length) return console.log('nothing deployed yet')
  for (const r of list) {
    console.log(`${r === list.at(-1) ? '*' : ' '} ${r.version}  sha-${r.revision}  ${r.digest.slice(0, 19)}…  ${r.deployedAt}`)
  }
  compose(list.at(-1).digest, ['ps'])
}

function down() {
  compose(`sha256:${'0'.repeat(64)}`, ['down', '--volumes'], { quiet: true, allowFail: true })
  run(['rm', '-f', '--volumes', registry], { quiet: true, allowFail: true })
  const ids = run(['image', 'ls', '-q', repo], { quiet: true, allowFail: true }).out.split('\n').filter(Boolean)
  if (ids.length) run(['image', 'rm', '-f', ...new Set(ids)], { quiet: true, allowFail: true })
  rmSync(join(cwd, '.deploy'), { recursive: true, force: true })
  console.log('containers, volumes, images and the registry of this lab are gone')
}

const [command, ...rest] = process.argv.slice(2)
const has = (flag) => rest.includes(flag)
const arg = rest.find((a) => !a.startsWith('--'))
try {
  if (!run(['info'], { quiet: true, allowFail: true }).ok) throw new Error('Docker is not reachable')
  if (command === 'ship') await ship(arg, { broken: has('--break'), skipTests: has('--skip-tests') })
  else if (command === 'test') test()
  else if (command === 'rollback') rollback()
  else if (command === 'status') status()
  else if (command === 'down') down()
  else throw new Error('commands: test, ship <version> [--break] [--skip-tests], rollback, status, down')
} catch (e) {
  console.error(`✘ ${e.message}`)
  process.exitCode = 1
}
