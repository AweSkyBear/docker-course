// Runs without a database or network: node --test
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { checkUrl, guardedLookup, isPublicAddress, parseTarget } from '../src/target.mjs'

test('private and special addresses are not public', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.18.0.2', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', '2002:7f00:1::']) {
    assert.equal(isPublicAddress(ip), false, ip)
  }
  for (const ip of ['1.1.1.1', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111']) assert.equal(isPublicAddress(ip), true, ip)
})

test('parseTarget rejects risky URLs', () => {
  for (const url of ['ftp://example.com', 'file:///etc/passwd', 'http://db:5432', 'http://localhost', 'http://example.com:6379',
    'http://user:pw@example.com', 'http://127.0.0.1', 'http://2130706433', 'http://0x7f.1', 'http://[::1]/', 'nonsense', 42]) {
    assert.throws(() => parseTarget(url), undefined, String(url))
  }
  assert.equal(parseTarget('https://example.com/x#y').url.href, 'https://example.com/x')
})

test('the allow-list matches host and port exactly', () => {
  assert.equal(parseTarget('http://api:3000/healthz', ['api:3000']).trusted, true)
  assert.throws(() => parseTarget('http://api:9229/', ['api:3000']))
  assert.throws(() => parseTarget('http://db:5432/', ['api:3000']))
})

test('a public-looking name that resolves to a private address is blocked', async () => {
  const err = await new Promise((resolve) => guardedLookup('localhost', { all: true }, resolve))
  assert.match(err.message, /private/)
})

test('checkUrl reports status, does not follow redirects, and times out', async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === '/slow') return // never answers
    if (req.url === '/redirect') return res.writeHead(302, { location: 'http://169.254.169.254/' }).end()
    res.writeHead(req.url === '/broken' ? 500 : 200).end('hello')
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => (server.closeAllConnections(), server.close()))
  const host = `127.0.0.1:${server.address().port}`
  const options = { allowedPrivateTargets: [host], timeoutMs: 300 }

  assert.deepEqual(pick(await checkUrl(`http://${host}/`, options)), { ok: true, status: 200, error: null })
  assert.deepEqual(pick(await checkUrl(`http://${host}/redirect`, options)), { ok: true, status: 302, error: null })
  assert.deepEqual(pick(await checkUrl(`http://${host}/broken`, options)), { ok: false, status: 500, error: null })
  assert.deepEqual(pick(await checkUrl(`http://${host}/slow`, options)), { ok: false, status: null, error: 'timeout' })
  assert.match((await checkUrl(`http://${host}/`)).error, /^blocked/)
})

const pick = ({ ok, status, error }) => ({ ok, status, error })
