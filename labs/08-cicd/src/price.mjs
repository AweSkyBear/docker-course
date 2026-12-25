// Pure logic: no database, no network. This is what unit tests are good at.
// Money is counted in cents, so there are no rounding surprises.
export function total(items) {
  if (!Array.isArray(items) || items.length === 0) throw new RangeError('an order needs at least one item')
  let cents = 0
  for (const { quantity, unitCents } of items) {
    if (!Number.isInteger(quantity) || quantity < 1) throw new RangeError('quantity must be a positive integer')
    if (!Number.isInteger(unitCents) || unitCents < 0) throw new RangeError('unitCents must be a non-negative integer')
    cents += quantity * unitCents
  }
  // 10 % off from 100.00 upwards
  return cents >= 10_000 ? Math.round(cents * 0.9) : cents
}
