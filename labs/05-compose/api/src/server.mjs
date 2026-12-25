import { createServer } from 'node:http'
import { countVisit } from './counter.mjs'
import { pool } from './db.mjs'

const PORT = Number(process.env.PORT ?? 3000)
const GREETING = process.env.GREETING ?? 'Hello'

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body) + '\n')
}

async function readJson(req) {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > 10_000) return undefined
  }
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const routes = {
  'GET /readyz': async (req, res) => {
    await pool.query('SELECT 1')
    json(res, 200, { status: 'ready' })
  },
  'GET /info': async (req, res) => json(res, 200, { greeting: GREETING, visits: await countVisit() }),
  'GET /entries': async (req, res) => {
    const { rows } = await pool.query('SELECT id, author, message, created_at FROM entries ORDER BY created_at DESC, id DESC LIMIT 50')
    json(res, 200, { entries: rows })
  },
  'POST /entries': async (req, res) => {
    const body = await readJson(req)
    const author = String(body?.author ?? '').trim()
    const message = String(body?.message ?? '').trim()
    if (!author || !message || author.length > 40 || message.length > 200) {
      return json(res, 400, { error: 'author (1-40 characters) and message (1-200 characters) are required' })
    }
    const { rows } = await pool.query('INSERT INTO entries (author, message) VALUES ($1, $2) RETURNING id, author, message, created_at', [author, message])
    json(res, 201, rows[0])
  },
}

const server = createServer(async (req, res) => {
  const handler = routes[`${req.method} ${req.url.split('?')[0]}`]
  if (!handler) return json(res, 404, { error: 'not found' })
  try {
    await handler(req, res)
  } catch (err) {
    console.error(`${req.method} ${req.url} failed: ${err.message}`)
    json(res, 503, { error: 'database unavailable' })
  }
})

server.listen(PORT, () => console.log(`api listening on port ${PORT}`))

process.on('SIGTERM', () => {
  console.log('SIGTERM received, closing')
  server.close(async () => {
    await pool.end()
    process.exit(0)
  })
  server.closeIdleConnections()
})
