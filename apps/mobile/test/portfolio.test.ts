import assert from 'node:assert/strict'
import { test } from 'node:test'
import { type Asset, type Quote, stalePrice } from '../src/crypto'
import {
  allocation,
  dayMove,
  decodeBook,
  decodeHoldings,
  encodeBook,
  formatCents,
  freshPrices,
  gainsOf,
  holdingSearch,
  type Money,
  type Paid,
  positionCents,
  signedCents,
  validAmount,
  validUnits,
  valueHoldings,
} from '../src/holdings'
import { catalog, type MarketPrice } from '../src/market'
import {
  applyShock,
  basket,
  concentration,
  heldFilings,
  nextStep,
  shocksFor,
  shockText,
  splitBy,
} from '../src/risk'
import type { ScreenerStockRow } from '../src/screener'
import { groupOf, groups } from '../src/sectors'
import { twoWays, typedNumber } from '../src/typed'

const now = Date.parse('2026-12-22T18:00:00Z')
const at = new Date(now).toISOString()
const coin = (id: Asset, price: number, change24h: number | null = null): [Asset, Quote] => [
  id,
  { id, price, change24h, week: [], updatedAt: at },
]
const stock = (
  symbol: string,
  price: number,
  change: number | null = null,
  when = at,
): [string, MarketPrice] => [symbol, { symbol, price, change, at: when }]
const coins = new Map([coin('bitcoin', 50000, 10), coin('ethereum', 2000)])
const markets = {
  USD: new Map([stock('AAPL', 200, -5), stock('XOM', 100, 0), stock('NVDA', 100, 25)]),
  CAD: new Map([stock('RY.TRT', 150, 2, '2026-12-22')]),
}
const value = (
  holdings: Record<string, string>,
  show: Money = 'USD',
  rate: number | null = 1.5,
  time = now,
) => valueHoldings(holdings, freshPrices(Object.keys(holdings), coins, markets, time), show, rate)

test('manual quantities are exact to cents including half cents and scientific notation', () => {
  assert.equal(positionCents('0.5', 82345.79), 4117290n)
  assert.equal(positionCents('10000000', 1.29e-7), 129n)
  assert.equal(positionCents('0.1', 0.15), 2n)
  assert.equal(positionCents('999999999999999', 1e21), 99999999999999900000000000000000000000n)
  assert.equal(
    formatCents(positionCents('999999999999999', 100000)),
    '$99,999,999,999,999,900,000.00',
  )
  assert.equal(formatCents(8n), '$0.08')
  assert.equal(signedCents(-123456.4), '-$1,234.56')
  assert.equal(signedCents(0.2), '$0.00')
  for (const s of ['0', '-1', '1e3', '0.0000000000001', '1,000', '1.1.2', 'NaN'])
    assert.equal(validUnits(s), false)
})

test('currencies convert once, exactly, in both directions', () => {
  assert.equal(positionCents('3', 100, 'CAD', 1.4394), 43182n)
  assert.equal(positionCents('3', 143.94, 'USD', 1.4394), 30000n)
  // 0.335 CAD: rounding to cents first would give 0.34 and then a cent too much.
  assert.equal(positionCents('1', 0.335, 'USD', 1.005), 33n)
  assert.throws(() => positionCents('1', 5, 'USD', 0))
  assert.throws(() => positionCents('1', Number.NaN))
})

test('saved coins still open, stocks fit beside them and anything unknown is refused', () => {
  assert.deepEqual(decodeHoldings(null), {})
  assert.deepEqual(decodeHoldings('{"bitcoin":"0.5"}'), { bitcoin: '0.5' })
  const mixed = { bitcoin: '0.5', AAPL: '3', 'RY.TRT': '10.25' }
  assert.deepEqual(decodeHoldings(JSON.stringify(mixed)), mixed)
  for (const bad of [
    '{"doge":"100"}',
    '{"bitcoin":1}',
    '{"USDCAD":"5"}',
    '{"constructor":"1"}',
    '[]',
  ])
    assert.throws(() => decodeHoldings(bad))
})

test('search finds coins and stocks with the exact symbol first', () => {
  assert.equal(holdingSearch('v')[0], 'V')
  assert.equal(holdingSearch('ry')[0], 'RY.TRT')
  assert.equal(holdingSearch(' apple ')[0], 'AAPL')
  assert.equal(holdingSearch('btc')[0], 'bitcoin')
  assert.equal(holdingSearch('').length, 80)
  assert.deepEqual(holdingSearch('nothing like it'), [])
})

test('a mixed total converts each currency and hides itself when anything is missing', () => {
  const mixed = { bitcoin: '0.01', AAPL: '5', 'RY.TRT': '10' }
  const usd = value(mixed)
  assert.equal(usd.total, 50000n + 100000n + 100000n)
  assert.equal(value(mixed, 'CAD').total, 75000n + 150000n + 150000n)
  assert.deepEqual(value(mixed, 'USD', null), {
    lines: [],
    total: null,
    missing: [],
    needsRate: true,
  })
  // One currency needs no exchange rate.
  assert.equal(value({ AAPL: '1' }, 'USD', null).total, 20000n)
  assert.equal(value({ 'RY.TRT': '1' }, 'CAD', null).total, 15000n)
  const without = value({ bitcoin: '1', solana: '1', KO: '2' })
  assert.deepEqual([without.total, without.missing], [null, ['solana', 'KO']])
})

test('coins go stale after 15 minutes and stock prices after seven days', () => {
  const fifteen = 900_000
  const quote = coins.get('bitcoin') as Quote
  assert.equal(stalePrice(quote, now + fifteen - 1), false)
  assert.deepEqual(value({ bitcoin: '1', AAPL: '1' }, 'USD', 1.5, now + fifteen).missing, [
    'bitcoin',
  ])
  assert.deepEqual(value({ AAPL: '1' }, 'USD', 1.5, now + 7 * 86_400_000).missing, ['AAPL'])
})

test('quantities and payments are saved together and a damaged record is refused', () => {
  const paid: Paid = { AAPL: { amount: '450.25', currency: 'CAD' } }
  const holdings = { AAPL: '3', bitcoin: '0.5' }
  assert.deepEqual(decodeBook(encodeBook(holdings, paid)), { holdings, paid })
  assert.deepEqual(decodeBook(encodeBook({}, {})), { holdings: {}, paid: {} })
  const bad = [
    '{}',
    'null',
    '{"units":{"AAPL":"3"}}',
    '{"units":{"AAPL":"3"},"paid":[]}',
    '{"units":{"AAPL":"3"},"paid":{"KO":{"amount":"5","currency":"USD"}}}',
    '{"units":{"AAPL":"3"},"paid":{"AAPL":null}}',
    '{"units":{"AAPL":"3"},"paid":{"AAPL":{"amount":"5","currency":"EUR"}}}',
    '{"units":{"AAPL":"3"},"paid":{"AAPL":{"amount":5,"currency":"USD"}}}',
  ]
  for (const value of bad) assert.throws(() => decodeBook(value), value)
  for (const amount of ['0', '0.00', '-5', '1,000', '1.005', '', '1e3', '5.'])
    assert.equal(validAmount(amount), false, amount)
  for (const amount of ['0.01', '1250.5', '999999999999999.99'])
    assert.equal(validAmount(amount), true, amount)
})

test('a comma from the number keypad is never read as a different number', () => {
  const read = { '3,50': '3.50', ',5': '0.5', '.5': '0.5', '0,125': '0.125', '1 250,50': '1250.50' }
  for (const [raw, value] of Object.entries(read)) assert.equal(typedNumber(raw), value, raw)
  for (const raw of ['1,250.50', '1.250,50', ' $1250.50 '])
    assert.equal(typedNumber(raw), '1250.50')
  assert.equal(typedNumber('1,500,000'), '1500000')
  // A thousand and a half, or 1.5: refused, with both ways out explained.
  assert.equal(validUnits(typedNumber('1,500')), false)
  assert.match(twoWays('1,500') ?? '', /Type 1500 .* or 1,5000 /)
  assert.equal(typedNumber('1,5000'), '1.5000')
  // Money has at most two decimal places, so this can only be a thousand and a half.
  assert.equal(typedNumber('1,500', 2), '1500')
  for (const raw of ['3,50', '1500', '0,125', '1,500,000', 'abc']) assert.equal(twoWays(raw), null)
  for (const raw of ['1,2,3', '1.2.3', '12,34.5', '-5', 'abc', ''])
    assert.equal(validUnits(typedNumber(raw)), false, raw)
})

test('gain or loss is today’s value minus what was paid', () => {
  const held = { AAPL: '3', XOM: '5', KO: '1' }
  const { lines } = valueHoldings(
    held,
    freshPrices(Object.keys(held), coins, { USD: new Map([...markets.USD, stock('KO', 70)]) }, now),
    'USD',
    null,
  )
  const gains = gainsOf(
    lines,
    { AAPL: { amount: '400', currency: 'USD' }, XOM: { amount: '600', currency: 'USD' } },
    'USD',
    null,
  )
  // Apple: 600 now for 400 paid. Exxon: 500 now for 600 paid. Together 1,100 for 1,000.
  assert.deepEqual(gains.each.get('AAPL'), { cents: 20000n, pct: 50 })
  assert.equal(gains.each.get('XOM')?.cents, -10000n)
  assert.deepEqual(gains.total, { cents: 10000n, pct: 10 })
  assert.deepEqual([gains.left, gains.needsRate], [['KO'], false])
  assert.equal(gainsOf(lines, {}, 'USD', null).total, null)
  assert.equal(gainsOf([], { AAPL: { amount: '1', currency: 'USD' } }, 'USD', null).total, null)
})

test('a payment in the other currency uses the same rate on both sides', () => {
  // 3 Apple shares are worth 600 US dollars, or 900 Canadian dollars at 1.5. Paid: 750 CAD.
  const paid: Paid = { AAPL: { amount: '750', currency: 'CAD' } }
  const held = { AAPL: '3' }
  const cad = gainsOf(value(held, 'CAD').lines, paid, 'CAD', 1.5)
  const usd = gainsOf(value(held, 'USD').lines, paid, 'USD', 1.5)
  assert.deepEqual([cad.total?.cents, usd.total?.cents], [15000n, 10000n])
  assert.equal(cad.total?.pct, 20)
  assert.equal(usd.total?.pct, 20)

  // The total needs no rate here, but the gain does.
  const without = gainsOf(value(held, 'USD', null).lines, paid, 'USD', null)
  assert.deepEqual([without.total, without.left, without.needsRate], [null, ['AAPL'], true])
  // One Canadian cent rounds to a US cent at 1.5 and to nothing at 2.5.
  const cent: Paid = { AAPL: { amount: '0.01', currency: 'CAD' } }
  assert.equal(gainsOf(value(held).lines, cent, 'USD', 2.5).total, null)
})

test('shares are in tenths, add up to exactly 100% and keep huge values exact', () => {
  const cents = 99999999999999900000n
  assert.deepEqual(
    allocation([{ cents }, { cents }, { cents }]).map((x) => [x.tenths, x.cents]),
    [
      [334, cents],
      [333, cents],
      [333, cents],
    ],
  )
  assert.deepEqual(
    allocation([{ cents: 1n }, { cents: 2n }]).map((x) => x.tenths),
    [667, 333],
  )
  assert.deepEqual(allocation([]), [])
  assert.deepEqual(allocation([{ cents: 0n }]), [])
})

test('the latest day adds up moves from the value before them', () => {
  // Bitcoin went from 100,000 to 110,000 cents and Apple from 100,000 to 95,000.
  const { lines } = value({ bitcoin: '0.022', AAPL: '4.75', ethereum: '1' })
  const day = dayMove(lines)
  assert.equal(day?.cents, 5000)
  assert.ok(Math.abs((day?.pct ?? 0) - 2.5) < 1e-9)
  assert.deepEqual(day?.left, ['ethereum'])
  assert.equal(dayMove(value({ ethereum: '1' }).lines), null)
})

test('every stock belongs to exactly one group', () => {
  const all = Object.values(groups).flatMap((g) => [...g.stocks] as string[])
  assert.equal(new Set(all).size, all.length)
  assert.deepEqual(all.sort(), [...Object.keys(catalog.USD), ...Object.keys(catalog.CAD)].sort())
  assert.equal(groupOf('bitcoin'), null)
})

test('the split and the facts describe the same portfolio', () => {
  // 1,000 of Bitcoin, 500 each of Apple and Exxon, and 200 of Royal Bank, in US dollars.
  const { lines } = value({ bitcoin: '0.02', AAPL: '2.5', XOM: '5', 'RY.TRT': '2' })
  const names = (split: Parameters<typeof splitBy>[1]) =>
    splitBy(lines, split).map((x) => [x.name, x.tenths])
  assert.deepEqual(names('type'), [
    ['Coins', 455],
    ['US stocks', 454],
    ['Canadian stocks', 91],
  ])
  assert.deepEqual(names('currency'), [
    ['US dollars', 909],
    ['Canadian dollars', 91],
  ])
  assert.equal(names('group').length, 4)
  assert.deepEqual(concentration(lines), [
    'Bitcoin is 45.5% of the total. If it alone fell 20%, the total would fall 9.1%.',
    'Your three largest holdings are 90.9% of the total, out of 4.',
  ])
  assert.match(concentration(value({ AAPL: '1' }).lines)[0], /^Apple is your only holding/)
})

test('a what-if moves only what it names', () => {
  const { lines } = value({ bitcoin: '0.02', AAPL: '2.5', XOM: '5', 'RY.TRT': '3' }, 'CAD')
  const after = (...x: [Parameters<typeof applyShock>[1], number]) => applyShock(lines, ...x, 'CAD')
  // 1,500 of Bitcoin, 750 each of Apple and Exxon, and 450 of Royal Bank, in Canadian dollars.
  assert.equal(after('all', -20).after, 276000)
  assert.equal(after('coin', -50).change, -75000)
  assert.deepEqual(
    after('USD', -10).moves.map((x) => x.id),
    ['AAPL', 'XOM'],
  )
  assert.deepEqual(
    after('tech', -10).moves.map((x) => x.id),
    ['AAPL'],
  )
  assert.equal(after('CAD', 100).change, 45000)
  assert.equal(after('top', -50).change, -75000)
  assert.equal(Math.round(after('dollar', 10).change), 30000)
})

test('a stronger US dollar lifts US prices in Canada and lowers Canadian ones in the US', () => {
  const held = { AAPL: '1', 'RY.TRT': '1' }
  assert.equal(Math.round(applyShock(value(held, 'CAD').lines, 'dollar', 5, 'CAD').change), 1500)
  const { change } = applyShock(value(held, 'USD').lines, 'dollar', 25, 'USD')
  assert.equal(Math.round(change), -2000)
})

test('only what-ifs that would change something are offered, in plain grammar', () => {
  const keys = (holdings: Record<string, string>, show: Money = 'USD') =>
    shocksFor(value(holdings, show).lines, show).map((x) => x.key)
  assert.deepEqual(keys({ bitcoin: '1' }), ['coin'])
  assert.deepEqual(keys({ AAPL: '1', NVDA: '1' }), ['USD', 'top'])
  assert.deepEqual(keys({ bitcoin: '1', AAPL: '1' }), ['coin', 'USD', 'tech', 'top', 'all'])
  assert.deepEqual(keys({ AAPL: '1' }, 'CAD'), ['USD', 'dollar'])
  assert.deepEqual(keys({}), [])
  const [coinShock, usShock] = shocksFor(value({ bitcoin: '1', AAPL: '1' }).lines, 'USD')
  assert.equal(shockText(coinShock, -25), 'All your coins fall 25%')
  assert.equal(shockText(usShock, 5), 'All your US stocks rise 5%')
  assert.equal(
    shockText({ key: 'dollar', chip: '', subject: 'The US dollar', start: 5 }, 5),
    'The US dollar rises 5% against the Canadian dollar',
  )
  assert.equal(nextStep(-5, 5), 5)
  assert.equal(nextStep(5, -5), -5)
  assert.equal(nextStep(-90, -5), null)
  assert.equal(nextStep(100, 5), null)
})

const row = (symbol: string, change: Partial<ScreenerStockRow>) =>
  ({
    symbol,
    company: symbol,
    marketCap: null,
    revenue: null,
    netMarginPct: null,
    pe: null,
    fcfYieldPct: null,
    latestFilingForm: null,
    latestFilingAt: null,
    latestEventId: null,
    ...change,
  }) as ScreenerStockRow

test('stocks as one company add up profits, count losses and name what is left out', () => {
  // 1,000 dollars in each. Yields of 10% and 2% make 6%, which is 16.7 and not the average of 30.
  const { lines } = value({ AAPL: '5', XOM: '10', bitcoin: '1' })
  const both = [row('AAPL', { pe: 10, fcfYieldPct: 4 }), row('XOM', { pe: 50, fcfYieldPct: null })]
  const x = basket(lines, both)
  assert.ok(Math.abs((x.pe ?? 0) - 1 / 0.06) < 1e-9)
  assert.deepEqual([x.count, x.peWithout, x.fcfYieldPct, x.fcfWithout], [2, [], 4, ['XOM']])
  const loss = row('XOM', { marketCap: 1000, revenue: 500, netMarginPct: -40 })
  const down = basket(lines, [both[0], loss])
  assert.deepEqual([down.pe, down.losing], [null, true])
  assert.deepEqual(basket(lines, []).peWithout, ['AAPL', 'XOM'])
})

test('filings come only from what is held, newest first', () => {
  const filed = (day: string, id: string) => ({
    latestFilingForm: '8-K',
    latestFilingAt: `2026-12-${day}T12:00:00Z`,
    latestEventId: id,
  })
  const rows = [
    row('AAPL', filed('01', 'a')),
    row('NVDA', filed('09', 'b')),
    row('XOM', filed('05', 'c')),
  ]
  assert.deepEqual(
    heldFilings([{ id: 'AAPL' }, { id: 'XOM' }, { id: 'KO' }], rows).map((x) => x.symbol),
    ['XOM', 'AAPL'],
  )
})
