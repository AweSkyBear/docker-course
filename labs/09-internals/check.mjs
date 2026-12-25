// Proves that the hand-made container works: node check.mjs
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const id = `dc09-check-${process.pid}`
const image = `${id}-image`
const workshop = `${id}-workshop`
const source = `${id}-export`
const tmp = mkdtempSync(join(tmpdir(), 'dc09-'))
let failed = 0

function docker(...args) {
  const r = spawnSync('docker', args, { encoding: 'utf8', cwd: import.meta.dirname })
  return { code: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}
function must(...args) {
  const r = docker(...args)
  if (r.code !== 0) throw new Error(`docker ${args.join(' ')}\n${r.out}`)
  return r.out
}
function check(description, ok, detail = '') {
  console.log(`${ok ? '✔' : '✘'} ${description}`)
  if (!ok) {
    failed++
    if (detail) console.log(detail.replace(/^/gm, '    '))
  }
}
const inWorkshop = (...cmd) => docker('exec', workshop, ...cmd)
const inBox = (script) => inWorkshop('/lab/minibox.sh', 'sh', '-c', script)

const info = docker('info', '--format', '{{.CgroupVersion}}')
if (info.code !== 0) {
  console.error('✘ Docker is not reachable. Start Docker and try again.\n' + info.out)
  process.exit(1)
}
if (info.out.split('\n')[0].trim() !== '2') {
  console.error('✘ This lab needs a cgroup v2 host (docker info shows the cgroup version).')
  process.exit(1)
}

try {
  must('build', '-q', '-t', image, '.')
  must('run', '-d', '--privileged', '--init', '--cgroupns=private', '--tmpfs', '/work:exec,size=128m', '--name', workshop, image)

  must('create', '--name', source, 'alpine:3.22')
  must('export', '-o', join(tmp, 'rootfs.tar'), source)
  must('save', '-o', join(tmp, 'image.tar'), 'alpine:3.22')
  must('cp', '-q', join(tmp, 'rootfs.tar'), `${workshop}:/root/rootfs.tar`)
  must('cp', '-q', join(tmp, 'image.tar'), `${workshop}:/root/image.tar`)
  check('workshop is ready', true)

  for (const step of ['01-rootfs', '02-cgroup', '03-network']) {
    const r = inWorkshop(`/lab/${step}.sh`)
    check(`${step}.sh succeeds`, r.code === 0, r.out)
  }

  let r = inBox('echo pid=$$; hostname; ps | wc -l')
  check('command runs as PID 1 with its own hostname', r.out.includes('pid=1\nminibox'), r.out)
  check('only its own processes are visible', Number(r.out.split('\n').at(-1)) <= 4, r.out)

  r = inBox('ls -A /; ls /lab /work')
  check('the old root filesystem is gone', r.out.includes('/lab: No such file') && !/^\.old$/m.test(r.out), r.out)

  inBox('echo hello >/written.txt; rm /etc/motd')
  r = inWorkshop('sh', '-c', 'cat /work/upper/written.txt; ls /work/lower/written.txt; stat -c "%F %t,%T" /work/upper/etc/motd; ls /work/lower/etc/motd')
  check('writes land in the upper layer only', r.out.includes('hello') && r.out.includes('/work/lower/written.txt: No such file'), r.out)
  check('a deletion becomes a whiteout (0,0 device)', r.out.includes('character special file 0,0') && r.out.includes('/work/lower/etc/motd'), r.out)

  r = inBox('ping -c1 -W2 10.99.0.1')
  check('the veth pair and bridge carry traffic', r.code === 0, r.out)

  r = inBox('cat /sys/fs/cgroup/memory.max /proc/self/cgroup')
  check('it sees its own cgroup as the root', r.out.includes('67108864') && r.out.includes('0::/'), r.out)

  r = inWorkshop('/lab/minibox.sh', 'tail', '/dev/zero')
  const events = inWorkshop('cat', '/sys/fs/cgroup/minibox/memory.events').out
  check('exceeding memory.max ends in exit code 137', r.code === 137, `exit ${r.code} ${r.out}`)
  check('the kernel counted the OOM kill', /oom_kill [1-9]/.test(events), events)

  r = inBox('for i in $(seq 1 50); do sleep 1 & done')
  check('pids.max stops a fork loop', r.out.includes("can't fork"), r.out)

  r = inWorkshop('/lab/dissect.sh')
  check('dissect.sh verifies every digest of the image', r.code === 0 && r.out.includes('all digests verified') && !r.out.includes('MISMATCH'), r.out)

  r = inWorkshop('/lab/teardown.sh')
  const left = inWorkshop('sh', '-c', 'ls -d /sys/fs/cgroup/minibox /run/netns/minibox /work/merged 2>/dev/null').out
  check('teardown.sh leaves nothing behind', r.code === 0 && left === '', r.out + left)
} catch (error) {
  check('lab ran without unexpected errors', false, error.message)
} finally {
  docker('rm', '-f', workshop, source)
  docker('rmi', '-f', image)
  rmSync(tmp, { recursive: true, force: true })
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
