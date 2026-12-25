import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { migrate } from '../../src/migrate.mjs'
import { startApp } from './helpers.mjs'

let app
before(async () => { app = await startApp() })
after(() => app?.stop())

test('a second run changes nothing', async () => {
  assert.deepEqual(await migrate(app.url), [])
})
test('the app reports ready when the database answers', async () => {
  assert.equal((await fetch(`${app.base}/readyz`)).status, 200)
})
