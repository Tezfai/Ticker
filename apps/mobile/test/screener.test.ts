import assert from 'node:assert/strict'
import test from 'node:test'
import type { Asset, Quote } from '../src/crypto'
import {
  buildStockCandidates,
  defaultStockFilter,
  parseScreenerBrief,
  parseScreenerSnapshot,
  type ScreenerStockRow,
  screenCoins,
  screenStocks,
} from '../src/screener'

const now = Date.parse('2026-12-25T16:00:00Z')
const freshAt = '2026-12-25T15:50:00Z'
const staleAt = '2026-12-10T15:50:00Z'

const makeRow = (overrides: Partial<ScreenerStockRow>): ScreenerStockRow => ({
  symbol: 'AAPL',
  company: 'Apple Inc.',
  price: 210,
  changePct: 1.8,
  quoteAt: freshAt,
  fiscalEnd: '2026-09-30',
  filingUrl: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/index.htm',
  revenue: 400_000_000_000,
  revenueYoYPct: 12,
  grossMarginPct: 48,
  operatingMarginPct: 31,
  netMarginPct: 26,
  fcf: 110_000_000_000,
  fcfMarginPct: 27.5,
  marketCap: 3_100_000_000_000,
  pe: 29,
  ps: 7.75,
  pfcf: 28,
  fcfYieldPct: 3.55,
  recentEventCount: 1,
  latestFilingForm: '10-K',
  latestFilingAt: '2026-11-01T12:00:00Z',
  latestEventId: '0000320193-26-000100',
  ...overrides,
})

test('screenStocks applies presets, custom numeric filters, sorting, and staleness checks deterministically', () => {
  const rows: ScreenerStockRow[] = [
    makeRow({ symbol: 'AAPL', grossMarginPct: 48, fcfYieldPct: 3.55, pe: 29, revenueYoYPct: 12 }),
    makeRow({
      symbol: 'MSFT',
      company: 'Microsoft',
      grossMarginPct: 69,
      operatingMarginPct: 44,
      fcfYieldPct: 2.4,
      pe: 34,
      revenueYoYPct: 16,
      recentEventCount: 2,
      latestFilingAt: '2026-12-20T12:00:00Z',
    }),
    makeRow({
      symbol: 'NVDA',
      company: 'NVIDIA',
      grossMarginPct: 75,
      operatingMarginPct: 62,
      fcfYieldPct: 1.9,
      pe: 42,
      revenueYoYPct: 65,
      changePct: -4.2,
    }),
    makeRow({
      symbol: 'JPM',
      company: 'JPMorgan',
      grossMarginPct: null,
      fcf: 40_000_000_000,
      fcfYieldPct: 5.1,
      pe: 14,
      revenueYoYPct: 6,
      quoteAt: staleAt,
      changePct: 9.5,
      recentEventCount: 0,
      latestFilingAt: null,
    }),
  ]

  const highMargin = screenStocks(rows, 'high_margin', defaultStockFilter, now)
  assert.deepEqual(
    highMargin.rows.map((r) => r.symbol),
    ['NVDA', 'MSFT'],
  )

  const valueFcf = screenStocks(rows, 'value_fcf', defaultStockFilter, now)
  assert.deepEqual(
    valueFcf.rows.map((r) => r.symbol),
    ['JPM', 'AAPL'],
  )

  const growth = screenStocks(rows, 'growth', defaultStockFilter, now)
  assert.deepEqual(
    growth.rows.map((r) => r.symbol),
    ['NVDA', 'MSFT', 'AAPL'],
  )

  // Stale JPM quote (+9.5%) must be excluded from US Movers.
  const movers = screenStocks(rows, 'movers', defaultStockFilter, now)
  assert.equal(movers.rows[0].symbol, 'NVDA')
  assert.equal(
    movers.rows.some((r) => r.symbol === 'JPM'),
    false,
  )

  // Custom filter narrows growth screen to P/E <= 35 sorted by lowest P/E.
  const custom = screenStocks(
    rows,
    'growth',
    { ...defaultStockFilter, maxPe: 35, sortBy: 'pe' },
    now,
  )
  assert.deepEqual(
    custom.rows.map((r) => r.symbol),
    ['AAPL', 'MSFT'],
  )

  const candidates = buildStockCandidates(highMargin.rows)
  assert.equal(candidates.length, 2)
  assert.equal(candidates[0].symbol, 'NVDA')
})

test('screenCoins ignores stale quotes and ranks fresh coins by 7d trend or 24h move', () => {
  const prices = new Map<Asset, Quote>([
    [
      'bitcoin',
      { id: 'bitcoin', price: 105000, change24h: 2.1, week: [100000, 105000], updatedAt: freshAt },
    ],
    [
      'ethereum',
      { id: 'ethereum', price: 3600, change24h: -5.4, week: [3200, 3600], updatedAt: freshAt },
    ],
    [
      'solana',
      {
        id: 'solana',
        price: 250,
        change24h: 22.0,
        week: [150, 250],
        updatedAt: '2026-12-25T15:00:00Z', // 60 min stale
      },
    ],
  ])

  const trend = screenCoins(prices, now, 'momentum_7d')
  assert.deepEqual(
    trend.rows.map((r) => r.id),
    ['ethereum', 'bitcoin'],
  )
  const vol = screenCoins(prices, now, 'movers_24h')
  assert.deepEqual(
    vol.rows.map((r) => r.id),
    ['ethereum', 'bitcoin'],
  )
})

test('screener parsers reject unknown tickers, unsafe URLs, and invalid leader citations', () => {
  const snap = parseScreenerSnapshot({
    asOf: freshAt,
    sources: { quotes: 'Finnhub', fundamentals: 'SEC EDGAR', events: 'SEC EDGAR' },
    warming: false,
    coverage: { total: 1, quotes: 1, fundamentals: 1, events: 0 },
    stocks: [
      makeRow({ symbol: 'AAPL', filingUrl: 'javascript:alert(1)' }),
      makeRow({ symbol: 'FAKE_TICKER' }),
    ],
  })
  assert.equal(snap.stocks.length, 1)
  assert.equal(snap.stocks[0].filingUrl, null)

  const brief = parseScreenerBrief({
    runId: 'r-1',
    asOf: freshAt,
    engine: 'openai',
    model: 'gpt-4.1-mini',
    cached: false,
    latencyMs: 1200,
    sourceSetHash: 'h1',
    screenTitle: 'High Margin',
    candidateCount: 1,
    headline: 'NVDA leads on margins.',
    leaders: [
      { symbol: 'NVDA', metricHighlight: '75%', rationale: 'Valid', citationId: 'C1' },
      { symbol: 'BAD', metricHighlight: '99%', rationale: 'Invalid cite', citationId: 'C99' },
    ],
    tradeoffs: ['Premium multiple'],
    watchNext: ['Next 10-Q'],
    citations: [{ id: 'C1', label: 'NVDA', source: 'Finnhub + SEC EDGAR', asOf: freshAt }],
    disclaimer: 'Research only.',
  })
  assert.equal(brief.leaders.length, 1)
  assert.equal(brief.leaders[0].symbol, 'NVDA')
})
