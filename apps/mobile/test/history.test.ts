import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type Amounts,
  decodeHistory,
  encodeHistory,
  type History,
  historyLimit,
  longerHistory,
  noHistory,
  plot,
  record,
  story,
} from '../src/history'
import { type Holdings, type Price, valueHoldings } from '../src/holdings'

const day = 86_400_000
const noon = new Date(2027, 0, 2, 12).getTime()

/** Values holdings as the app does. A price of null is missing. */
const market =
  (coin: number | null, stock: number | null, rate: number | null) =>
  (held: Holdings): Amounts | null => {
    const prices = new Map<string, Price>()
    const at = '2027-01-02T12:00:00Z'
    if (coin !== null) prices.set('bitcoin', { price: coin, currency: 'USD', change: null, at })
    if (stock !== null) prices.set('SHOP.TRT', { price: stock, currency: 'CAD', change: null, at })
    const [USD, CAD] = (['USD', 'CAD'] as const).map(
      (m) => valueHoldings(held, prices, m, rate).total,
    )
    return USD === null || CAD === null ? null : { USD, CAD }
  }
const add = (h: History, held: Holdings, total: ReturnType<typeof market>, at: number) =>
  record(h, held, total, at, true) ?? h

test('a price move and an edit are told apart, in both currencies', () => {
  const one = add(noHistory, { bitcoin: '1' }, market(100, null, 1.5), noon)
  assert.deepEqual(one.points, [
    { day: '2027-01-02', value: { USD: 10000n, CAD: 15000n }, moved: { USD: 0n, CAD: 0n } },
  ])
  assert.equal(story(one.points, 'USD'), null)
  // The price rises by $20, then one more coin is bought at the new price.
  const two = add(one, { bitcoin: '2' }, market(120, null, 1.5), noon + day)
  assert.deepEqual(story(two.points, 'USD'), {
    from: '2027-01-02',
    start: 10000n,
    end: 24000n,
    change: 14000n,
    prices: 2000n,
    own: 12000n,
  })
  // Only the exchange rate moves, so only the Canadian total does.
  const three = add(two, { bitcoin: '2' }, market(120, null, 1.4), noon + 2 * day)
  assert.equal(three.points[2].moved.USD, 0n)
  assert.equal(three.points[2].moved.CAD, 33600n - 36000n)
})

test('selling everything is the reader’s own change, and an empty portfolio adds no days', () => {
  const held = { bitcoin: '1' }
  let h = add(noHistory, held, market(100, null, 1.5), noon)
  assert.equal(record(noHistory, {}, market(100, null, 1.5), noon, true), null)
  h = add(h, {}, market(90, null, 1.5), noon + day)
  assert.deepEqual(h.points[1].value, { USD: 0n, CAD: 0n })
  const told = story(h.points, 'USD')
  assert.equal(told?.prices, -1000n)
  assert.equal(told?.own, -9000n)
  assert.equal(record(h, {}, market(80, null, 1.5), noon + 2 * day, true), null)
  // Buying again later doesn't count the moves in between.
  h = add(h, held, market(50, null, 1.5), noon + 9 * day)
  assert.equal(h.points.length, 3)
  assert.equal(h.points[2].moved.USD, 0n)
})

test('one day keeps one point, and waits 15 minutes unless holdings change', () => {
  const held = { bitcoin: '1' }
  let h = add(noHistory, held, market(100, null, 1.5), noon)
  h = add(h, held, market(110, null, 1.5), noon + day)
  assert.equal(record(h, held, market(150, null, 1.5), noon + day + 60_000, true), null)
  assert.equal(record(h, held, market(110, null, 1.5), noon + day + 3_600_000, true), null)
  h = add(h, held, market(105, null, 1.5), noon + day + 3_600_000)
  assert.equal(h.points.length, 2)
  assert.equal(h.points[1].moved.USD, 500n)
  // A typing mistake that is put right leaves nothing behind.
  h = add(h, { bitcoin: '100' }, market(105, null, 1.5), noon + day + 3_601_000)
  h = add(h, held, market(105, null, 1.5), noon + day + 3_602_000)
  assert.equal(h.points.length, 2)
  assert.equal(story(h.points, 'USD')?.own, 0n)
  assert.equal(story(h.points, 'USD')?.prices, 500n)
})

test('corrections on the first day are where the count starts', () => {
  let h = add(noHistory, { bitcoin: '1' }, market(100, null, 1.5), noon)
  h = add(h, { bitcoin: '3' }, market(130, null, 1.5), noon + 3_600_000)
  assert.deepEqual(h.points, [
    { day: '2027-01-02', value: { USD: 39000n, CAD: 58500n }, moved: { USD: 0n, CAD: 0n } },
  ])
})

test('nothing is recorded while a price or the rate is missing', () => {
  const held = { bitcoin: '1', 'SHOP.TRT': '1' }
  const h = add(noHistory, held, market(100, 50, 1.5), noon)
  for (const total of [market(null, 50, 1.5), market(100, null, 1.5), market(100, 50, null)]) {
    assert.equal(record(noHistory, held, total, noon, true), null)
    assert.equal(record(h, held, total, noon + day, true), null)
  }
  // A sold stock without a price holds the record up, but only for three days.
  const left = { bitcoin: '1' }
  assert.equal(record(h, left, market(100, null, 1.5), noon + day, true), null)
  assert.equal(record(h, left, market(100, null, 1.5), noon + 4 * day, false), null)
  const late = record(h, left, market(100, null, 1.5), noon + 4 * day, true)
  assert.equal(late?.points[1].moved.USD, 0n)
  assert.equal(late?.points[1].value.USD, 10000n)
})

test('travelling west stays on the later day, and the limit drops the oldest', () => {
  const held = { bitcoin: '1' }
  let h = add(noHistory, held, market(100, null, 1.5), noon)
  h = add(h, held, market(101, null, 1.5), noon + day)
  h = add(h, held, market(102, null, 1.5), noon)
  assert.deepEqual(
    h.points.map((p) => p.day),
    ['2027-01-02', '2027-01-03'],
  )
  assert.equal(h.points[1].value.USD, 10200n)
  for (let i = 2; i < historyLimit + 40; i++)
    h = add(h, held, market(100 + i, null, 1.5), noon + i * day)
  assert.equal(h.points.length, historyLimit)
  const told = story(h.points, 'USD')
  assert.equal(told?.own, 0n)
  assert.equal(told?.prices, BigInt(historyLimit - 1) * 100n)
})

test('two years of random prices and edits match a separate count', () => {
  let seed = 7
  const random = () => {
    seed = (seed * 48271) % 2147483647
    return seed / 2147483647
  }
  let [coin, stock, rate] = [40000, 120, 1.37]
  let held: Holdings = { bitcoin: '0.5' }
  let h = add(noHistory, held, market(coin, stock, rate), noon)
  let last = market(coin, stock, rate)(held)
  const own: Amounts = { USD: 0n, CAD: 0n }
  for (let i = 1; i < 700; i++) {
    coin *= 0.97 + random() * 0.06
    stock *= 0.98 + random() * 0.04
    rate *= 0.997 + random() * 0.006
    const total = market(coin, stock, rate)
    h = add(h, held, total, noon + i * day)
    if (random() < 0.2) {
      const before = total(held)
      held = random() < 0.1 ? {} : { bitcoin: String(random().toFixed(6)), 'SHOP.TRT': '7' }
      const after = total(held)
      assert.ok(before && after)
      for (const m of ['USD', 'CAD'] as const) own[m] += after[m] - before[m]
      h = add(h, held, total, noon + i * day + 1000)
    }
    last = total(held)
  }
  for (const m of ['USD', 'CAD'] as const) {
    const told = story(h.points, m)
    assert.ok(told && last)
    assert.equal(told.own, own[m])
    assert.equal(told.end, last[m])
    assert.equal(told.start + told.prices + told.own, told.end)
  }
  const raw = encodeHistory(h)
  assert.deepEqual(decodeHistory(raw), h)
  // Stored as typed: the store keeps these letters, so two years fit in about forty small pieces.
  assert.ok(encodeURIComponent(raw).length < 72_000, String(encodeURIComponent(raw).length))
})

test('a damaged record is refused, and none is an empty history', () => {
  assert.equal(decodeHistory(null), noHistory)
  assert.deepEqual(decodeHistory(encodeHistory(noHistory)), noHistory)
  const row = '20270102_10000_0_15000_0'
  const raw = (days: unknown, units: unknown = { bitcoin: '1' }, at: unknown = 1) =>
    JSON.stringify({ units, at, days })
  assert.equal(decodeHistory(raw(row)).points[0].value.CAD, 15000n)
  for (const bad of [
    'null',
    '{}',
    '[',
    raw(5),
    raw('20270102_1_0_1'),
    raw('20270230_1_0_1_0'),
    raw('20271302_1_0_1_0'),
    raw('20270102_-1_0_1_0'),
    raw('20270102_1.5_0_1_0'),
    raw(`${row}~${row}`),
    raw(`20270103_1_0_1_0~${row}`),
    raw(row, { bitcoin: '-1' }),
    raw(row, { nothing: '1' }),
    raw(row, { bitcoin: '1' }, 'x'),
  ])
    assert.throws(() => decodeHistory(bad), bad)
})

test('the longer record is kept whole', () => {
  const held = { bitcoin: '1' }
  const short = add(noHistory, held, market(100, null, 1.5), noon)
  const long = add(short, held, market(90, null, 1.5), noon + day)
  assert.equal(longerHistory(short, long), long)
  assert.equal(longerHistory(long, short), long)
  assert.equal(longerHistory(short, { ...short }), short)
  assert.equal(longerHistory(noHistory, short), short)
})

test('the line is spaced by date and points to real days', () => {
  const at = (d: string, usd: bigint) => ({
    day: d,
    value: { USD: usd, CAD: usd },
    moved: { USD: 0n, CAD: 0n },
  })
  const points = [at('2027-01-01', 1000n), at('2027-01-02', 2000n), at('2027-01-06', 6000n)]
  assert.deepEqual(plot(points, 'USD'), {
    values: [10, 20, 30, 40, 50, 60],
    nearest: [0, 1, 1, 2, 2, 2],
  })
  assert.deepEqual(plot(points.slice(0, 1), 'USD').values, [])
  assert.deepEqual(plot([], 'USD').values, [])
  const wide = plot([at('2025-01-01', 1000n), at('2027-01-01', 3000n)], 'USD')
  assert.equal(wide.values.length, 200)
  assert.equal(wide.values[0], 10)
  assert.equal(wide.values.at(-1), 30)
  assert.equal(wide.nearest.at(-1), 1)
})
