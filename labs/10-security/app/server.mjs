// A small service with a secret, a cache and one deliberate bug (/file). Lab use only.
import { createHmac } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'

// *_FILE convention: prefer a mounted file, accept a plain variable for the "before" version.
function secret(name) {
  const file = process.env[`${name}_FILE`]
  const value = file ? readFileSync(file, 'utf8').trim() : process.env[name]
  if (!value) throw new Error(`${name} or ${name}_FILE is required`)
  return value
}
const signingKey = secret('SIGNING_KEY')

// The smallest possible Redis client: one command per connection.
function incr(key) {
  return new Promise((resolve, reject) => {
    const socket = connect(6379, process.env.REDIS_HOST ?? 'cache')
    socket.setTimeout(1000, () => socket.destroy(new Error('cache timeout')))
    socket.once('error', reject)
    socket.once('data', (d) => {
      socket.end()
      resolve(Number(d.toString().slice(1)))
    })
    socket.write(`INCR ${key}\r\n`)
  })
}

const routes = {
  '/healthz': () => 'ok\n',
  '/': async () => `visit ${await incr('visits')}, running as uid ${process.getuid()}\n`,
  '/sign': (q) => createHmac('sha256', signingKey).update(q.get('message') ?? '').digest('hex') + '\n',
  '/scratch': () => {
    writeFileSync('/tmp/scratch.txt', new Date().toISOString())
    return 'wrote /tmp/scratch.txt\n'
  },
  // THE BUG: reads any path the process may read. It stands in for "an attacker got into the app".
  '/file': (q) => readFileSync(q.get('path') ?? '', 'utf8'),
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const route = routes[url.pathname]
  try {
    if (!route) throw new Error('not found')
    const body = await route(url.searchParams)
    res.end(body)
  } catch (error) {
    res.statusCode = route ? 500 : 404
    res.end(error.message + '\n')
  }
})
server.listen(3000, () => console.log('listening on 3000'))
process.on('SIGTERM', () => server.close(() => process.exit(0)))
