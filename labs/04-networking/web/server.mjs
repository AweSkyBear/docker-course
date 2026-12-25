// The web service: one HTML page that calls the API through the proxy.
import { createServer } from 'node:http'
import { hostname } from 'node:os'

const HOST = process.env.HOST ?? '0.0.0.0'
const PORT = Number(process.env.PORT ?? 3000)

const page = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Three containers, one door</title>
<body style="font: 18px/1.5 system-ui; max-width: 40rem; margin: 4rem auto">
<h1>Three containers, one door</h1>
<p>Served by the web container <code>${hostname()}</code>.</p>
<p id="out">Calling /api/ ...</p>
<script>
  fetch('/api/')
    .then((r) => r.json())
    .then((d) => (document.getElementById('out').textContent = 'The API answered: ' + JSON.stringify(d)))
    .catch((e) => (document.getElementById('out').textContent = 'The API call failed: ' + e.message))
</script>
</body>
</html>`

const server = createServer((req, res) => {
  console.log(`${req.method} ${req.url}`)
  if (req.url !== '/') {
    res.writeHead(404, { 'content-type': 'text/plain' })
    return res.end('web: not found\n')
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(page)
})

server.listen(PORT, HOST, () => console.log(`web listening on ${HOST}:${PORT}`))
process.on('SIGTERM', () => {
  server.close(() => process.exit(0))
  server.closeAllConnections()
})
