// Automated check for lab 03. Needs only Node 24 and a running Docker engine: node check.mjs
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const here = import.meta.dirname
const PG = 'postgres:17-alpine'
const ALPINE = 'alpine:3.22'
const PORT = 18031
const id = `dc03-check-${process.pid}`
const made = { containers: new Set(), volumes: new Set(), images: new Set() }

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

const volume = (name) => {
  const v = `${id}-${name}`
  made.volumes.add(v)
  return v
}
const run = (name, args) => {
  const c = `${id}-${name}`
  made.containers.add(c)
  docker(['run', '-d', '--name', c, ...args])
  return c
}
const remove = (c) => docker(['rm', '-f', '-v', c])

async function until(description, probe, ms = 60_000) {
  const deadline = Date.now() + ms
  let last
  while (Date.now() < deadline) {
    try {
      last = await probe()
      if (last) return last
    } catch (err) {
      last = err.message
    }
    await sleep(400)
  }
  throw new Error(`timed out waiting for ${description} (last: ${last})`)
}

// -h 127.0.0.1 matters: during first-start initialisation Postgres listens on the Unix socket only.
const pgReady = (c) =>
  until(`${c} to accept connections`, () => docker(['exec', c, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { allowFail: true }).code === 0)
const sql = (c, query) => docker(['exec', c, 'psql', '-U', 'postgres', '-d', 'shop', '-Atc', query]).stdout

if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0) {
  console.error('✘ Cannot reach the Docker engine. Start Docker Desktop (or dockerd) and try again.')
  process.exit(1)
}

const tmp = mkdtempSync(join(tmpdir(), 'dc03-'))
const backups = join(tmp, 'backups')
const site = join(tmp, 'site')
mkdirSync(backups)
cpSync(join(here, 'site'), site, { recursive: true })

const pgArgs = (vol) => [
  '-e', 'POSTGRES_PASSWORD=demo-only',
  '-e', 'POSTGRES_DB=shop',
  ...(vol ? ['-v', `${vol}:/var/lib/postgresql/data`] : []),
]
const withInit = ['-v', `${join(here, 'init')}:/docker-entrypoint-initdb.d:ro`]

try {
  // 1. The writable layer dies with the container
  const scratch = run('scratch', [ALPINE, 'sh', '-c', 'echo hello > /note.txt; sleep 300'])
  await until('note.txt', () => docker(['exec', scratch, 'cat', '/note.txt'], { allowFail: true }).stdout === 'hello')
  remove(scratch)
  run('scratch', [ALPINE, 'sleep', '300'])
  assert(docker(['exec', scratch, 'cat', '/note.txt'], { allowFail: true }).code !== 0, 'a file in the writable layer is gone after the container is replaced')
  remove(scratch)

  // 2. A named volume survives, init scripts run once
  const data = volume('pgdata')
  let db = run('db', [...pgArgs(data), ...withInit, PG])
  await pgReady(db)
  assert(sql(db, 'SELECT count(*) FROM products') === '3', 'init scripts created and seeded the products table')
  sql(db, "INSERT INTO products (name, price_cents) VALUES ('Compass', 2700)")
  docker(['stop', db])
  remove(db)
  db = run('db', [...pgArgs(data), ...withInit, PG])
  await pgReady(db)
  assert(sql(db, 'SELECT count(*) FROM products') === '4', 'a new container on the same volume still has the added row')
  assert(docker(['logs', db]).out.includes('Skipping initialization'), 'init scripts are skipped when the volume already has a database')

  // 3. Logical backup: pg_dump -> new volume
  docker(['exec', db, 'pg_dump', '-U', 'postgres', '-d', 'shop', '-Fc', '-f', '/tmp/shop.dump'])
  docker(['cp', `${db}:/tmp/shop.dump`, join(backups, 'shop.dump')])
  assert(readFileSync(join(backups, 'shop.dump')).subarray(0, 5).toString() === 'PGDMP', 'pg_dump produced a custom-format archive on the host')
  const restored = run('restored', [...pgArgs(volume('restored')), PG])
  await pgReady(restored)
  docker(['cp', join(backups, 'shop.dump'), `${restored}:/tmp/shop.dump`])
  docker(['exec', restored, 'pg_restore', '-U', 'postgres', '-d', 'shop', '--no-owner', '--exit-on-error', '/tmp/shop.dump'])
  assert(sql(restored, 'SELECT count(*) FROM products') === '4', 'the dump restores into a database on a new volume')
  remove(restored)

  // 4. Cold volume backup with a helper container
  docker(['stop', db])
  docker(['run', '--rm', '-v', `${data}:/source:ro`, '-v', `${backups}:/backup`, ALPINE, 'tar', 'czf', '/backup/pgdata.tar.gz', '-C', '/source', '.'])
  assert(existsSync(join(backups, 'pgdata.tar.gz')) && statSync(join(backups, 'pgdata.tar.gz')).size > 100_000, 'a helper container archived the stopped database volume')
  const copy = volume('copy')
  docker(['run', '--rm', '-v', `${copy}:/target`, '-v', `${backups}:/backup:ro`, ALPINE, 'tar', 'xzf', '/backup/pgdata.tar.gz', '-C', '/target'])
  const clone = run('clone', [...pgArgs(copy), PG])
  await pgReady(clone)
  assert(sql(clone, "SELECT price_cents FROM products WHERE name = 'Compass'") === '2700', 'Postgres starts from the unpacked archive')
  remove(clone)
  remove(db)

  // 5. Read-only bind mount
  const web = run('site', ['-p', `127.0.0.1:${PORT}:80`, '-v', `${site}:/usr/share/nginx/html:ro`, 'nginx:alpine'])
  const page = async () => (await fetch(`http://127.0.0.1:${PORT}/`, { headers: { connection: 'close' } })).text()
  await until('the site', async () => (await page()).includes('Harbour notes v1'))
  writeFileSync(join(site, 'index.html'), '<h1>Harbour notes v2</h1>')
  assert(await until('the edited page', async () => (await page()).includes('Harbour notes v2')), 'an edit on the host is served without a restart')
  assert(docker(['exec', web, 'touch', '/usr/share/nginx/html/nope'], { allowFail: true }).out.includes('Read-only file system'), 'the container cannot write to the read-only mount')

  // 6. Volume permissions for a non-root user
  const broken = `${id}-broken`
  const fixed = `${id}-fixed`
  for (const [tag, file] of [[broken, 'Dockerfile.broken'], [fixed, 'Dockerfile']]) {
    made.images.add(tag)
    docker(['build', '-q', '-t', tag, '-f', join('permissions', file), 'permissions'])
  }
  const bad = volume('perm-bad')
  assert(docker(['run', '--rm', '-v', `${bad}:/data`, broken], { allowFail: true }).out.includes('EACCES'), 'the broken image fails with EACCES on a new volume')
  docker(['run', '--rm', '-v', `${bad}:/data`, ALPINE, 'chown', '-R', '1000:1000', '/data'])
  assert(docker(['run', '--rm', '-v', `${bad}:/data`, broken], { allowFail: true }).out.includes('1 line(s)'), 'a one-off chown repairs the existing volume')
  assert(docker(['run', '--rm', '-v', `${volume('perm-good')}:/data`, fixed], { allowFail: true }).out.includes('1 line(s)'), 'the fixed image works with a new volume')
} catch (err) {
  assert(false, 'the check ran to the end', err.message)
} finally {
  for (const c of made.containers) docker(['rm', '-f', '-v', c], { allowFail: true })
  for (const v of made.volumes) docker(['volume', 'rm', '-f', v], { allowFail: true })
  for (const i of made.images) docker(['rmi', '-f', i], { allowFail: true })
  rmSync(tmp, { recursive: true, force: true })
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
