// The SSRF guard. Dockyard fetches URLs that users type in, from inside our network, so an attacker
// would love to make it fetch http://db:5432 or http://169.254.169.254 (cloud metadata).
//
// 1. parseTarget: cheap syntax rules, used by the API to give a friendly 422.
// 2. guardedLookup / checkUrl: the real protection, used by the worker at connection time. The
//    address that was checked is the address we connect to, so a DNS answer that changes between
//    "check" and "connect" (DNS rebinding) does not help an attacker.
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

const v4 = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) v4.addSubnet(address, prefix, 'ipv4')

// For IPv6 an allow-list is simpler: only 2000::/3 is public unicast. Then remove the parts of it
// that can embed or tunnel to an IPv4 address, plus documentation ranges.
const v6Public = new net.BlockList()
v6Public.addSubnet('2000::', 3, 'ipv6')
const v6Special = new net.BlockList()
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  v6Special.addSubnet(address, prefix, 'ipv6')
}

export function isPublicAddress(ip) {
  const family = net.isIP(ip)
  if (family === 4) return !v4.check(ip, 'ipv4')
  if (family === 6) return v6Public.check(ip, 'ipv6') && !v6Special.check(ip, 'ipv6')
  return false
}

export class TargetError extends Error {}

const portOf = (url) => Number(url.port || (url.protocol === 'https:' ? 443 : 80))
const hostOf = (url) => url.hostname.replace(/^\[|\]$/g, '').toLowerCase()

export function parseTarget(input, allowedPrivateTargets = []) {
  if (typeof input !== 'string' || input.length > 2000) throw new TargetError('url must be a string of at most 2000 characters')
  let url
  try {
    url = new URL(input)
  } catch {
    throw new TargetError('url is not a valid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TargetError('only http and https URLs are allowed')
  if (url.username || url.password) throw new TargetError('URLs with credentials are not allowed')
  url.hash = ''

  const host = hostOf(url)
  const port = portOf(url)
  const trusted = allowedPrivateTargets.includes(`${host}:${port}`)
  if (!trusted) {
    if (port !== 80 && port !== 443) throw new TargetError('only ports 80 and 443 are allowed')
    if (net.isIP(host) ? !isPublicAddress(host) : !host.includes('.')) {
      throw new TargetError('private and internal addresses are not allowed')
    }
  }
  return { url, trusted }
}

// Drop-in replacement for dns.lookup that refuses private answers.
export function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err)
    const bad = addresses.find((a) => !isPublicAddress(a.address))
    if (bad || addresses.length === 0) return callback(new TargetError('host resolves to a private address'))
    if (options.all) callback(null, addresses)
    else callback(null, addresses[0].address, addresses[0].family)
  })
}

// One GET, redirects not followed (a public site could redirect to a private address), body ignored.
export function checkUrl(input, { allowedPrivateTargets = [], timeoutMs = 5000 } = {}) {
  const started = performance.now()
  const result = (r) => ({
    ok: false, status: null, error: null, latencyMs: Math.round(performance.now() - started), ...r,
  })
  return new Promise((resolve) => {
    let target
    try {
      target = parseTarget(input, allowedPrivateTargets)
    } catch (err) {
      return resolve(result({ error: `blocked: ${err.message}` }))
    }
    const { url, trusted } = target
    const req = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        agent: false,
        signal: AbortSignal.timeout(timeoutMs), // covers DNS, connect, TLS and headers
        headers: { 'user-agent': 'Dockyard/1.0 (uptime check)', accept: '*/*' },
        ...(trusted ? {} : { lookup: guardedLookup }),
      },
      (res) => {
        const status = res.statusCode
        resolve(result({ ok: status >= 200 && status < 400, status }))
        res.destroy()
      },
    )
    req.on('error', (err) => {
      const timedOut = err.name === 'AbortError' || err.name === 'TimeoutError'
      const error = err instanceof TargetError ? `blocked: ${err.message}` : timedOut ? 'timeout' : err.code || err.message
      resolve(result({ error: String(error).slice(0, 200) }))
    })
  })
}
