// Audits containers against the checklist of module 10. Exit code 0 = everything passed.
//   node audit.mjs CONTAINER...                  asks Docker itself
//   docker inspect CONTAINER... | node audit.mjs reads the JSON from standard input
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const names = process.argv.slice(2)
let json
if (names.length) {
  const r = spawnSync('docker', ['inspect', ...names], { encoding: 'utf8' })
  if (r.status !== 0) {
    console.error(r.stderr || 'could not run docker')
    process.exit(2)
  }
  json = r.stdout
} else {
  json = readFileSync(0, 'utf8').replace(/^\uFEFF/, '')
}

const SECRET_NAME = /(PASS(WORD|WD)?|SECRET|TOKEN|KEY|CREDENTIALS?)$/i
const HARMLESS_CAPS = ['NET_BIND_SERVICE']
const HOST_PATHS = ['/', '/etc', '/proc', '/sys', '/dev', '/boot', '/root', '/home', '/var', '/var/lib/docker', '/run', '/var/run']
const list = (v) => v ?? []
const cap = (c) => c.toUpperCase().replace(/^CAP_/, '')

const rules = [
  ['runs as a non-root user', (c) => !/^(|0|root)(:|$)/.test(c.Config.User) || `User is "${c.Config.User}"`],
  ['is not privileged', (c) => !c.HostConfig.Privileged],
  ['has a read-only root filesystem', (c) => c.HostConfig.ReadonlyRootfs],
  ['drops ALL capabilities', (c) => list(c.HostConfig.CapDrop).map(cap).includes('ALL')],
  [
    'adds no dangerous capability',
    (c) => {
      const bad = list(c.HostConfig.CapAdd).map(cap).filter((x) => !HARMLESS_CAPS.includes(x))
      return !bad.length || `adds ${bad.join(', ')}`
    },
  ],
  ['sets no-new-privileges', (c) => list(c.HostConfig.SecurityOpt).some((o) => /^no-new-privileges([:=]true)?$/.test(o))],
  ['keeps seccomp and AppArmor on', (c) => !list(c.HostConfig.SecurityOpt).some((o) => /unconfined/.test(o))],
  [
    'shares no host namespace',
    (c) => {
      const h = c.HostConfig
      const shared = ['NetworkMode', 'PidMode', 'IpcMode', 'UTSMode'].filter((k) => h[k] === 'host')
      return !shared.length || shared.join(', ')
    },
  ],
  ['cannot reach the Docker socket', (c) => !list(c.Mounts).some((m) => /docker(\.proxy)?\.sock$/.test(`${m.Source}`) || /docker\.sock$/.test(m.Destination))],
  [
    'mounts no sensitive host path',
    (c) => {
      const bad = list(c.Mounts).filter((m) => m.Type === 'bind' && HOST_PATHS.includes(m.Source))
      return !bad.length || bad.map((m) => m.Source).join(', ')
    },
  ],
  ['has a memory limit', (c) => c.HostConfig.Memory > 0],
  ['has a process limit', (c) => c.HostConfig.PidsLimit > 0],
  [
    'has no secret in its environment',
    (c) => {
      const bad = list(c.Config.Env).filter((e) => SECRET_NAME.test(e.split('=')[0])).map((e) => e.split('=')[0])
      return !bad.length || `found ${bad.join(', ')}` // the name, never the value
    },
  ],
  [
    'publishes no port on all interfaces',
    (c) => {
      const open = Object.entries(c.HostConfig.PortBindings ?? {}).filter(([, b]) => list(b).some((x) => ['', '0.0.0.0', '::'].includes(x.HostIp ?? '')))
      return !open.length || open.map(([p]) => p).join(', ')
    },
  ],
]

let failed = 0
for (const container of JSON.parse(json)) {
  console.log(`\n${container.Name.replace(/^\//, '')}`)
  for (const [description, test] of rules) {
    const result = test(container)
    const ok = result === true
    if (!ok) failed++
    console.log(`  ${ok ? '✔' : '✘'} ${description}${typeof result === 'string' ? `  (${result})` : ''}`)
  }
}
console.log(failed ? `\n${failed} finding(s)` : '\nNo findings')
process.exit(failed ? 1 : 0)
