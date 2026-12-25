import { createServer } from 'node:http'
import { total } from './price.mjs'

const revision = process.env.REVISION ?? 'dev'
// Lab switch: an image built with SIMULATE_FAILURE=1 starts but never becomes ready.
const broken = process.env.SIMULATE_FAILURE === '1'

export function createApp(pool) {
  async function route(req) {
    const { pathname } = new URL(req.url, 'http://localhost')
    const key = `${req.method} ${pathname}`

    if (key === 'GET /livez') return [200, { ok: true }]
    if (key === 'GET /readyz') {
      if (broken) return [503, { ready: false }]
      await pool.query('SELECT 1')
      return [200, { ready: true }]
    }
    if (key === 'GET /version') return [200, { revision }]
    if (key === 'GET /orders') {
      const { rows } = await pool.query('SELECT id, customer, total_cents AS "totalCents" FROM orders ORDER BY id')
      return [200, rows]
    }
    if (key === 'POST /orders') {
      let body = ''
      for await (const chunk of req) body += chunk
      let order
      try {
        order = JSON.parse(body)
        order.totalCents = total(order.items)
      } catch (e) {
        return [400, { error: e.message }]
      }
      const { rows } = await pool.query(
        'INSERT INTO orders (customer, total_cents) VALUES ($1, $2) RETURNING id, customer, total_cents AS "totalCents"',
        [order.customer, order.totalCents],
      )
      return [201, rows[0]]
    }
    return [404, { error: 'not found' }]
  }

  return createServer(async (req, res) => {
    const [status, body] = await route(req).catch((e) => {
      console.error(e.message)
      return [503, { error: 'unavailable' }]
    })
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body) + '\n')
  })
}
