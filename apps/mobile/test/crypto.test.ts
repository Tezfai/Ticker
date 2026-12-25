import assert from 'node:assert/strict'
import { test } from 'node:test'
import { changeColor, day, night } from '../src/colors'
import { parsePrices, priceColor, weekLine } from '../src/crypto'

test('only known USD crypto IDs and valid prices and times survive the mobile boundary', () => {
  const now = Date.now()
  const row = {
    id: 'bitcoin',
    week: [],
    change24h: null,
    price: 1,
    updatedAt: new Date(now).toISOString(),
  }
  const data = { source: 'CoinGecko', currency: 'USD', rows: [row] }
  assert.deepEqual(parsePrices(data, now), [row])
  assert.throws(() => parsePrices({ ...data, currency: 'CAD' }, now))
  for (const change of [
    { id: 'btc' },
    { change24h: Infinity },
    { week: [-1] },
    { price: 0 },
    { updatedAt: new Date(now + 61000).toISOString() },
  ]) {
    assert.throws(() => parsePrices({ ...data, rows: [{ ...row, ...change }] }, now))
  }
})

test('color is gray through both boundaries and scales symmetrically to a cap', () => {
  for (const c of [day, night]) {
    const color = (change: number | null) => priceColor(change, c.muted, c.light)
    for (const n of [null, -0.8, 0, 0.8]) assert.equal(color(n), c.muted)
    for (const sign of [-1, 1]) {
      assert.notEqual(color(0.81 * sign), c.muted)
      assert.notEqual(color(sign * 2), color(sign * 4))
      assert.equal(color(sign * 4), color(sign * 6))
    }
    assert.equal(color(4).toUpperCase(), c.gain)
    assert.equal(color(-4).toUpperCase(), c.loss)
    assert.equal(changeColor(0.1, c), c.gain)
    assert.equal(changeColor(-0.1, c), c.loss)
    for (const value of [0, null, undefined]) assert.equal(changeColor(value, c), c.muted)
  }
})

test('signed changes and neutral labels have at least 4.5:1 contrast on both surfaces', () => {
  function luminance(hex: string) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const c of [day, night]) {
    for (const surface of [c.bg, c.panel]) {
      for (const label of [c.gain, c.loss, c.muted]) {
        const a = luminance(label)
        const b = luminance(surface)
        assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5)
      }
    }
  }
})

test('price line preserves sample order and places the marker on the last observation', () => {
  assert.equal(weekLine([]), null)
  assert.equal(weekLine([5]), null)
  assert.equal(weekLine([2, 2])?.path, 'M0.00 60.00 L320.00 60.00')
  assert.equal(weekLine([2, 2])?.lastY, 60)
  assert.equal(weekLine([2, 1])?.lastY, 114)
  assert.equal(weekLine([1, 5, 4])?.lastY, 33)
  assert.deepEqual(weekLine([3, 1, 5]), {
    path: 'M0.00 60.00 L160.00 114.00 L320.00 6.00',
    low: 1,
    high: 5,
    lastY: 6,
  })
})
