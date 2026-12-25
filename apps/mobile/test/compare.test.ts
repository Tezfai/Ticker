import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareCoins, comparisonPartner, comparisonPlot } from '../src/compare'
import type { Asset, Quote } from '../src/crypto'

const now = Date.UTC(2026, 10, 3, 12)
const a: Quote = {
  id: 'bitcoin',
  price: 100,
  change24h: 3.5,
  updatedAt: new Date(now).toISOString(),
  week: [80, 40, 100],
}
const b: Quote = { ...a, id: 'ethereum', price: 3, change24h: -2, week: [2, 2.5, 3] }

test('each coin starts at zero on a shared percent scale, independently of its current quote', () => {
  const result = compareCoins({ ...a, price: 110 }, b, now)
  assert.equal(result.gap, 5.5)
  assert.equal(compareCoins(b, a, now).gap, -5.5)
  assert.ok(result.pair)
  assert.deepEqual(result.pair, [
    [0, -50, 25],
    [0, 25, 50],
  ])
  const { lines, zero } = comparisonPlot(result.pair, 320, 160)
  assert.equal(zero, 80)
  assert.equal(lines[0].points[0].y, zero)
  assert.equal(lines[1].points[0].y, zero)
  assert.equal(lines[0].points[2].y, lines[1].points[1].y)
  assert.equal(lines[1].points[2].y, 8)
  assert.equal(lines[0].points[1].y, 152)
})

test('flat series remain centered and equal 24-hour moves show a zero difference', () => {
  const { pair, gap } = compareCoins(
    { ...a, week: [1, 1] },
    { ...b, change24h: 3.5, week: [2, 2] },
    now,
  )
  assert.equal(gap, 0)
  assert.ok(pair)
  const { lines, zero } = comparisonPlot(pair, 220, 140)
  assert.equal(zero, 70)
  assert.equal(lines[0].path, 'M6.00 70.00 L214.00 70.00')
  assert.equal(lines[1].path, lines[0].path)
})

test('incomplete or unmatched histories hide the overlay without suppressing valid daily changes', () => {
  for (const week of [[], [1], [1, 2], [0, 2, 4]]) {
    const result = compareCoins(a, { ...b, week }, now)
    assert.equal(result.pair, undefined)
    assert.equal(result.gap, 5.5)
    assert.ok(result.reason)
  }
  const result = compareCoins(a, { ...b, change24h: null }, now)
  assert.equal(result.gap, null)
  assert.ok(result.pair)
})

test('missing and stale quotes suppress both comparisons at the 15-minute boundary', () => {
  assert.ok(compareCoins(a, b, now + 899999).pair)
  for (const quote of [undefined, { ...b, updatedAt: new Date(now - 900000).toISOString() }]) {
    const result = compareCoins(a, quote, now)
    assert.equal(result.pair, undefined)
    assert.equal(result.gap, null)
    assert.ok(result.reason)
  }
})

test('comparison defaults exclude the initial coin and prefer a fresh matching series', () => {
  const prices = new Map<Asset, Quote>([
    ['bitcoin', a],
    ['ethereum', b],
    ['solana', { ...b, id: 'solana' }],
  ])
  assert.equal(comparisonPartner('bitcoin', prices, now), 'ethereum')
  assert.equal(comparisonPartner('solana', prices, now), 'bitcoin')
  prices.set('bitcoin', { ...a, week: [] })
  assert.equal(comparisonPartner('solana', prices, now), 'ethereum')
  assert.equal(comparisonPartner('bitcoin', new Map(), now), 'ethereum')
})
