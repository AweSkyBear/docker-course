import assert from 'node:assert/strict'
import { test } from 'node:test'
import { total } from '../../src/price.mjs'

test('adds up quantity times price', () => {
  assert.equal(total([{ quantity: 2, unitCents: 500 }, { quantity: 1, unitCents: 250 }]), 1250)
})
test('gives 10 % off from 100.00', () => {
  assert.equal(total([{ quantity: 1, unitCents: 9_999 }]), 9_999)
  assert.equal(total([{ quantity: 1, unitCents: 10_000 }]), 9_000)
})
test('rejects empty orders and odd quantities', () => {
  assert.throws(() => total([]), RangeError)
  assert.throws(() => total([{ quantity: 0, unitCents: 100 }]), RangeError)
  assert.throws(() => total([{ quantity: 1.5, unitCents: 100 }]), RangeError)
})
