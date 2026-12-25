import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { startApp } from './helpers.mjs'

let app
before(async () => { app = await startApp() })
after(() => app?.stop())
beforeEach(() => app.pool.query('TRUNCATE orders RESTART IDENTITY'))

const post = (body) => fetch(`${app.base}/orders`, { method: 'POST', body: JSON.stringify(body) })

test('stores an order and returns it in the list', async () => {
  const res = await post({ customer: 'ada', items: [{ quantity: 3, unitCents: 700 }] })
  assert.equal(res.status, 201)
  assert.equal((await res.json()).totalCents, 2100)

  const list = await (await fetch(`${app.base}/orders`)).json()
  assert.deepEqual(list.map((o) => o.customer), ['ada'])
})
test('an invalid order is rejected and not stored', async () => {
  assert.equal((await post({ customer: 'bob', items: [] })).status, 400)
  assert.deepEqual(await (await fetch(`${app.base}/orders`)).json(), [])
})
test('the database itself refuses negative totals', async () => {
  // A mock would accept this happily. Only a real Postgres knows the CHECK constraint.
  await assert.rejects(
    app.pool.query('INSERT INTO orders (customer, total_cents) VALUES ($1, $2)', ['eve', -1]),
    { code: '23514' },
  )
})
