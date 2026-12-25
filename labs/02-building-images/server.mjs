// The quote board: static files plus a small JSON API. No dependencies.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

// All configuration comes from environment variables, each with a sensible default.
const port = Number(process.env.PORT ?? 3000)
const info = {
  title: process.env.BOARD_TITLE ?? 'Quote board',
  color: process.env.BOARD_COLOR ?? '#1d63ed',
  version: process.env.APP_VERSION ?? 'dev',
  installedAt: await installedAt(),
}

// Quotes live in memory: new ones are lost when the process ends (Module 03 fixes that).
const quotes = JSON.parse(await readFile(new URL('quotes.json', import.meta.url), 'utf8'))

const files = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/style.css': ['public/style.css', 'text/css; charset=utf-8'],
}

const server = createServer(async (req, res) => {
  const route = `${req.method} ${req.url}`
  console.log(route)
  try {
    if (route === 'GET /api/info') return json(res, 200, info)
    if (route === 'GET /api/quotes') return json(res, 200, quotes)
    if (route === 'POST /api/quotes') return await addQuote(req, res)
    if (req.method === 'GET' && Object.hasOwn(files, req.url)) {
      const [file, type] = files[req.url]
      res.writeHead(200, { 'content-type': type })
      return res.end(await readFile(new URL(file, import.meta.url)))
    }
    json(res, 404, { error: 'not found' })
  } catch (error) {
    console.error(error)
    json(res, 500, { error: 'internal error' })
  }
})

server.listen(port, () => console.log(`${info.title} ${info.version} listening on port ${port}`))

// `docker stop` sends SIGTERM. Without this handler, Docker would wait 10 seconds and then kill us.
process.on('SIGTERM', () => {
  console.log('SIGTERM received, closing')
  server.close(() => process.exit(0))
  server.closeIdleConnections()
})

async function addQuote(req, res) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 10_000) return json(res, 413, { error: 'too large' })
  }
  let quote
  try {
    quote = JSON.parse(body)
  } catch {
    return json(res, 400, { error: 'send JSON' })
  }
  if (typeof quote?.text !== 'string' || !quote.text.trim()) return json(res, 400, { error: 'text is required' })
  quotes.push({ text: quote.text, author: String(quote.author || 'anonymous') })
  json(res, 201, quotes.at(-1))
}

async function installedAt() {
  try {
    const file = new URL('vendor/installed.json', import.meta.url)
    return JSON.parse(await readFile(file, 'utf8')).installedAt
  } catch {
    return null // tools/install.mjs has not been run
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}
