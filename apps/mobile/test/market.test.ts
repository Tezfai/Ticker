import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dailyChange, marketRows, parseList, parseSummary } from '../src/market'

const now = Date.parse('2026-12-23T17:00:00Z')
test('daily charts use the last two observations and mute a week-old series', () => {
  const series = [
    { date: '2026-12-18', close: 150 },
    { date: '2026-12-21', close: 100 },
    { date: '2026-12-22', close: 102 },
  ]
  assert.equal(dailyChange(series, now), 2)
  assert.equal(dailyChange([...series, { date: '2026-12-23', close: 51 }], now), -50)
  assert.equal(dailyChange(series.slice(0, 1), now), null)
  assert.equal(dailyChange(series, Date.parse('2026-12-29T00:00:00Z')), null)
})

const listed = {
  symbol: 'AAPL',
  at: new Date(now).toISOString(),
  price: 101,
  change: 1,
  trend: [100, 99, 101],
}

test('markets keep private pins in selection order within their own directory', () => {
  const saved = ['SHOP.TRT', 'NVDA', 'USDCAD', 'AAPL', 'NVDA']
  const usd = marketRows('USD', '', saved)
  assert.equal(usd.length, 24)
  assert.deepEqual(
    usd.slice(0, 2).map(([symbol]) => symbol),
    ['NVDA', 'AAPL'],
  )
  assert.deepEqual(marketRows('CAD', '', saved, true), [['SHOP.TRT', 'Shopify']])
  assert.deepEqual(marketRows('USD', '  nvidIa  ', saved, true), [['NVDA', 'NVIDIA']])
  assert.equal(marketRows('FX', 'usd / cad', saved)[0][0], 'USDCAD')
  assert.equal(marketRows('CAD', '', saved).length, 6)
  assert.equal(marketRows('FX', '', saved).length, 3)
  assert.deepEqual(marketRows('USD', 'nvidia', [], true), [])
  assert.deepEqual(marketRows('USD', 'missing', saved), [])
})

test('stock price rows reject mixed feeds, malformed prices and incorrect trends', () => {
  const response = { market: 'USD', source: 'Finnhub', rows: [listed] }
  const mixed = [
    listed,
    { ...listed, symbol: 'SHOP.TRT' },
    { ...listed, symbol: 'MSFT', trend: [101, 102, 103] },
    { ...listed, symbol: 'META', price: 0 },
    { ...listed, symbol: 'AMZN', change: -101 },
    { ...listed, symbol: 'NVDA', at: new Date(now + 61000).toISOString() },
  ]
  const parsed = parseList({ ...response, rows: mixed }, now)
  assert.deepEqual([...parsed.prices.keys()], ['AAPL', 'MSFT'])
  assert.deepEqual(parsed.prices.get('AAPL'), listed)
  assert.equal(parsed.prices.get('MSFT')?.trend, undefined)
  assert.throws(() => parseList({ ...response, market: 'CAD' }, now))
  assert.throws(() => parseList({ ...response, source: 'other' }, now))
  assert.throws(() => parseList({ ...response, rows: [listed, listed] }, now))
  assert.throws(() => parseList({ ...response, rows: [] }, now))
})

test('daily trends end at the displayed value and never cross directory boundaries', () => {
  const sample = { symbol: 'SHOP.TRT', at: '2026-12-22', change: null, price: 4, trend: [3, 2, 4] }
  const prices = parseList(
    {
      market: 'CAD',
      source: 'Alpha Vantage',
      rows: [sample, { ...sample, symbol: 'RY.TRT', trend: [3, 2] }, { ...sample, symbol: 'AAPL' }],
    },
    now,
  ).prices
  assert.deepEqual(prices.get('SHOP.TRT')?.trend, [3, 2, 4])
  assert.equal(prices.get('RY.TRT')?.trend, undefined)
  assert.equal(prices.has('AAPL'), false)
})
const example = {
  source: 'Tiingo',
  proxy: 'neutral',
  up: 12,
  flat: 2,
  down: 7,
  stale: 2,
  total: 24,
  checkedAt: new Date(now).toISOString(),
  expiresAt: new Date(now + 900_000).toISOString(),
}

test('the US summary distinguishes incomplete coverage from a flat market', () => {
  assert.deepEqual(parseSummary(example, now), example)
  const stale = { ...example, proxy: 'stale', up: 0, flat: 0, down: 0, stale: 24 }
  assert.deepEqual(parseSummary(stale, now), stale)
  for (const update of [
    { source: 'other' },
    { proxy: 'strong' },
    { proxy: ['up'] },
    { total: 23 },
    { down: 9 },
    { stale: -1 },
    { up: 1.5 },
  ])
    assert.throws(() => parseSummary({ ...example, ...update }, now))
})

test('expired, malformed and future market summaries are never used', () => {
  const at = (ms: number) => new Date(now + ms).toISOString()
  assert.throws(() => parseSummary(example, now + 900_000))
  assert.throws(() => parseSummary(null, now))
  for (const update of [
    { checkedAt: 'invalid' },
    { checkedAt: at(60_001) },
    { expiresAt: at(900_001) },
    { checkedAt: at(1_000), expiresAt: at(500) },
    { expiresAt: null },
  ])
    assert.throws(() => parseSummary({ ...example, ...update }, now))
})
