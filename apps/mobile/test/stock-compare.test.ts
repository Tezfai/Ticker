import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ScreenerStockRow } from '../src/screener'
import { currentPrice, type Point, parseStock, type StockDetail } from '../src/stock'
import {
  alignPrices,
  alignYears,
  compareChoices,
  figureRows,
  peerRows,
  peersOf,
  valueRange,
} from '../src/stock-compare'
import type { AnnualStatement } from '../src/valuation'

const now = Date.parse('2026-12-22T18:00:00Z')
const days = (from: number, closes: number[]): Point[] =>
  closes.map((close, i) => ({ date: `2026-12-${String(from + i).padStart(2, '0')}`, close }))
const url = 'https://www.sec.gov/Archives/edgar/data/1/2/0000000001-26-000001-index.htm'
const year = (end: string, metrics: AnnualStatement['metrics']): AnnualStatement => ({
  end,
  filed: end,
  form: '10-K',
  url,
  metrics,
})
const stock = (symbol: string, change: Partial<StockDetail> = {}): StockDetail => ({
  symbol,
  currency: symbol.endsWith('.TRT') ? 'CAD' : 'USD',
  history: [],
  disputed: false,
  quote: null,
  annual: null,
  ...change,
})

test('prices line up by date, so a holiday in one country shifts nothing', () => {
  const a = { name: 'A', history: days(1, [100, 110, 120, 130]) }
  const b = {
    name: 'B',
    history: [...days(1, [50]), ...days(3, [45, 55]), ...days(9, [99])],
  }
  const result = alignPrices(a, b)
  assert.ok('pair' in result)
  assert.deepEqual(result.dates, ['2026-12-01', '2026-12-03', '2026-12-04'])
  const rounded = result.pair.map((x) => x.map((n) => Math.round(n * 1000) / 1000))
  assert.deepEqual(rounded, [
    [0, 20, 30],
    [0, -10, 10],
  ])
})

test('a chart is withheld without history, shared days or an unadjusted split', () => {
  const a = { name: 'A', history: days(1, [100, 110]) }
  const reason = (b: Point[], first = a) => {
    const result = alignPrices(first, { name: 'B', history: b })
    return 'reason' in result ? result.reason : ''
  }
  assert.match(reason([]), /^No price history for B right now/)
  assert.match(reason(days(10, [1, 2])), /share too few days/)
  assert.match(reason(days(1, [400, 100])), /^B jumps too far/)
  assert.match(reason(days(1, [30, 20])), /^B jumps too far/)
  assert.match(reason(days(1, [10, 200])), /^B jumps too far/)
  assert.equal(reason(days(1, [100, 75])), '')
})

test('years match by fiscal year, and a gap or a missing figure ends the chart', () => {
  const a = [
    year('2023-09-30', { revenue: 100, netIncome: 10 }),
    year('2024-09-30', { revenue: 150, netIncome: 30 }),
    year('2025-09-30', { revenue: 200, netIncome: -20 }),
  ]
  const b = [
    year('2024-12-31', { revenue: 10, netIncome: 5 }),
    year('2025-12-31', { revenue: 8, netIncome: 4 }),
  ]
  const sales = alignYears(a, b, 'sales')
  assert.deepEqual(sales?.years, ['2024', '2025'])
  assert.deepEqual(
    sales?.pair.map((x) => Math.round(x[1])),
    [33, -20],
  )
  assert.deepEqual(alignYears(a, b, 'profit')?.pair, [
    [20, -10],
    [50, 50],
  ])
  assert.equal(alignYears(a, b, 'cash'), null)
  assert.equal(alignYears([a[0], a[2]], [a[0], a[2]], 'sales'), null)
  assert.equal(alignYears(a, [], 'sales'), null)
})

test('the table uses fresh prices only and leaves a dash where a filing has no figure', () => {
  const quote = { price: 50, change: 1.5, at: '2026-12-22T17:00:00Z' }
  const history = [
    year('2024-12-31', { revenue: 1e9 }),
    year('2025-12-31', {
      revenue: 2e9,
      netIncome: 5e8,
      operatingCashFlow: 6e8,
      capex: 1e8,
      cash: 1e8,
      dilutedShares: 1e8,
    }),
  ]
  const annual = { form: '10-K', end: '2025-12-31', filed: '2026-02-01', url, rows: [], history }
  const a = stock('AAPL', { quote, annual })
  const thin = { ...annual, history: [year('2025-12-31', { revenue: 4e9 })] }
  const b = stock('KO', { history: days(20, [200, 210]), annual: thin })
  const { price, business, range } = figureRows(a, b, now)
  const read = (rows: typeof price, label: string) => rows.find((x) => x.label === label)?.values
  assert.deepEqual(read(price, 'Price'), ['$50.00', '$210.00'])
  assert.deepEqual(read(price, 'Latest day'), ['+1.50%', '+5.00%'])
  assert.deepEqual(read(price, 'Price to earnings'), ['10.0×', '—'])
  assert.deepEqual(read(price, 'Price to free cash'), ['10.0×', '—'])
  assert.deepEqual(read(business, 'Sales growth, 1 year'), ['+100.0%', '—'])
  assert.equal(read(business, 'Gross margin'), undefined)
  assert.equal(range.length, 3)
  const old = stock('AAPL', { quote: { ...quote, at: '2026-12-01T00:00:00Z' }, annual })
  assert.equal(currentPrice(old, now), null)
  assert.deepEqual(read(figureRows(old, b, now).price, 'Price to earnings'), undefined)

  // A Canadian stock has no yearly figures, so the other side isn't shown against dashes.
  const canadian = stock('RY.TRT', { history: days(20, [200, 210]) })
  const mixed = figureRows(a, canadian, now)
  assert.deepEqual(
    mixed.price.map((x) => x.values),
    [
      ['$50.00 USD', '$210.00 CAD'],
      ['+1.50%', '+5.00%'],
    ],
  )
  assert.deepEqual([mixed.business, mixed.range], [[], []])
})

test('three cases rise in order and need real free cash flow', () => {
  const full = { revenue: 2e9, operatingCashFlow: 6e8, capex: 1e8, cash: 0, dilutedShares: 1e8 }
  const [low, middle, high] = valueRange([year('2025-12-31', full)], 50) ?? []
  assert.ok(low > 0 && low < middle && middle < high)
  // A bank reports operating cash flow only, which says little about its value.
  const { capex, ...bank } = full
  assert.equal(capex, 1e8)
  assert.equal(valueRange([year('2025-12-31', bank)], 50), null)
  assert.equal(valueRange([], 50), null)
})

test('similar companies come first, starting with the same country', () => {
  assert.deepEqual(peersOf('NVDA'), ['AMD', 'AVGO'])
  assert.equal(peersOf('RY.TRT')[0], 'TD.TRT')
  assert.deepEqual(peersOf('JPM'), ['BRK.B', 'RY.TRT', 'TD.TRT'])
  assert.deepEqual(peersOf('PLD'), [])
  assert.equal(compareChoices('AAPL', '').length, 29)
  assert.deepEqual(compareChoices('AAPL', 'shopify'), ['SHOP.TRT'])
  assert.ok(!compareChoices('AAPL', 'app').includes('AAPL'))
})

test('peers are ranked, gaps are named and a middle needs three', () => {
  const rows = [
    { symbol: 'NVDA', pe: 30, netMarginPct: 50 },
    { symbol: 'AMD', pe: 180, netMarginPct: -5 },
    { symbol: 'AVGO', pe: 40, netMarginPct: null },
  ] as ScreenerStockRow[]
  const group = ['NVDA', 'AMD', 'AVGO']
  const pe = peerRows(group, rows, 'pe')
  assert.deepEqual(
    pe.found.map((x) => x.symbol),
    ['AMD', 'AVGO', 'NVDA'],
  )
  assert.equal(pe.middle, 40)
  const margin = peerRows(group, rows, 'netMarginPct')
  assert.deepEqual([margin.middle, margin.without], [null, ['AVGO']])
})

test('an answer with an impossible price or a foreign link is refused', () => {
  const good = stock('AAPL', { history: days(1, [1, 2]) })
  assert.equal(parseStock(good).symbol, 'AAPL')
  assert.throws(() => parseStock({ ...good, history: days(1, [0]) }))
  const annual = { form: '10-K', end: '', filed: '', rows: [], url: 'https://example.com' }
  assert.throws(() => parseStock({ ...good, annual }))
})
