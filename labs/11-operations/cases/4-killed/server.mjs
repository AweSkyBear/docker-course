import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'

const cacheMb = Number(process.env.CACHE_MB ?? 150)
const cache = []

console.log(`warming a ${cacheMb} MB cache`)
while (cache.length < cacheMb) {
  cache.push(Buffer.alloc(1024 * 1024, 1)) // filled, so the kernel must back it with real memory
  if (cache.length % 10 === 0) {
    console.log(`cache: ${cache.length} MB, process: ${Math.round(process.memoryUsage.rss() / 1024 / 1024)} MB`)
    await sleep(50)
  }
}

createServer((req, res) => res.end('hello from case 4\n')).listen(3000, '0.0.0.0', () => {
  console.log('listening on port 3000')
})

process.on('SIGTERM', () => process.exit(0))
