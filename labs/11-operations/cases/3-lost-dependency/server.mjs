// One image, two roles: ROLE=prices serves data, ROLE=shop calls prices.
import { createServer } from 'node:http'

const role = process.env.ROLE
const pricesUrl = process.env.PRICES_URL

async function handler(req, res) {
  if (role === 'prices') return res.end('{"coffee":3}\n')
  try {
    const upstream = await fetch(pricesUrl)
    res.end('shop got prices: ' + (await upstream.text()))
  } catch (err) {
    console.error(`GET ${pricesUrl} failed: ${err.cause?.code ?? err.message}`)
    res.statusCode = 502
    res.end('shop cannot reach prices\n')
  }
}

const port = role === 'prices' ? 4000 : 3000
createServer(handler).listen(port, '0.0.0.0', () => console.log(`${role} listening on port ${port}`))

process.on('SIGTERM', () => process.exit(0))
