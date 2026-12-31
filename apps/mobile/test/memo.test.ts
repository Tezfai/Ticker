import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Filing } from '../src/feed'
import { buildMemo, memoFile, memoHtml, memoText, memoThesis } from '../src/memo'
import type { Point, StockDetail } from '../src/stock'
import type { Thesis } from '../src/theses'
import type { AnnualStatement } from '../src/valuation'

const now = Date.parse('2026-12-22T18:00:00Z')
const url = 'https://www.sec.gov/Archives/edgar/data/1/2/0000000001-26-000001-index.htm'
const days = (closes: number[]): Point[] =>
  closes.map((close, i) => ({ date: `2026-12-${18 + i}`, close }))
const year = (end: string, metrics: AnnualStatement['metrics']): AnnualStatement => ({
  end,
  filed: '2026-10-30',
  form: '10-K',
  url,
  metrics,
})
const history = [
  year('2025-09-27', { revenue: 80e9, netIncome: 8e9, operatingCashFlow: 12e9, capex: 2e9 }),
  year('2026-09-26', {
    revenue: 100e9,
    netIncome: 10e9,
    operatingCashFlow: 14e9,
    capex: 2e9,
    dilutedShares: 1e9,
  }),
]
const stock = (change: Partial<StockDetail> = {}): StockDetail => ({
  symbol: 'AAPL',
  currency: 'USD',
  history: days([100, 104, 110]),
  disputed: false,
  quote: { price: 120, change: 1, at: '2026-12-22T17:00:00Z' },
  annual: { form: '10-K', end: '2026-09-26', filed: '2026-10-30', url, rows: [], history },
  ...change,
})
const filing = (title: string): Filing => ({
  id: '0000000001-26-000001',
  symbol: 'AAPL',
  company: 'Apple',
  form: '8-K',
  title,
  importance: 2,
  filedAt: '2026-12-01',
  url,
})
const thesis = (change: Partial<Thesis> = {}): Thesis => ({
  id: 'a',
  assetKind: 'USD',
  assetId: 'AAPL',
  symbol: 'AAPL',
  currency: 'USD',
  direction: 'bullish',
  horizon: '90d',
  disclosure: 'long',
  createdAt: '2026-12-01T15:00:00Z',
  resolveAt: '2027-03-01T15:00:00Z',
  entryPrice: 100,
  entryAt: '2026-12-01T15:00:00Z',
  entrySource: 'Finnhub',
  versions: [
    {
      version: 1,
      createdAt: '2026-12-01T15:00:00Z',
      summary: 'Services keep growing.',
      catalysts: '',
      invalidation: 'Sales fall for two quarters.',
      targetPrice: 130,
      note: '',
    },
  ],
  hidden: false,
  resolution: null,
  ...change,
})
const section = (memo: ReturnType<typeof buildMemo>, title: string) => {
  const found = memo.blocks.find((x) => x.title === title)
  return found && [...(found.lines ?? []), ...(found.table?.rows ?? []).flat()].join(' | ')
}

test('the opening lines say the price, the change, the sales and the worth in words', () => {
  const memo = buildMemo({
    detail: stock(),
    now,
    filings: [],
    results: { from: '2027-01-28', to: '2027-01-29', sources: ['Finnhub', 'Alpha Vantage'] },
  })
  assert.equal(memo.title, 'Apple (AAPL)')
  const text = section(memo, 'In short') ?? ''
  assert.match(text, /One share cost \$120\.00 on Dec 22, 2026\./)
  assert.match(text, /closing price has risen 10\.0% since Dec 18, 2026/)
  assert.match(text, /\$100\.0B in the fiscal year that ended on Sep 26, 2026.*risen 25\.0%/)
  // 120 × 1 billion shares, against a profit of 10 billion.
  assert.match(text, /worth \$120\.0B, or 12\.0 times that profit/)
  assert.match(text, /between Jan 28, 2027 and Jan 29, 2027/)
  assert.match(
    section(memo, 'The business, year by year') ?? '',
    /2026 \| \$100\.0B \| \$10\.00B \| \$12\.00B/,
  )
})

test('a loss, a missing price and an old price are said, never filled in', () => {
  const lost = [year('2026-09-26', { revenue: 5e9, netIncome: -2e9, dilutedShares: 1e9 })]
  const detail = stock({
    quote: { price: 120, change: 1, at: '2026-11-01T17:00:00Z' },
    history: [],
    annual: { form: '10-K', end: '2026-09-26', filed: '2026-10-30', url, rows: [], history: lost },
  })
  const memo = buildMemo({ detail, now, filings: null })
  const text = memoText(memo)
  assert.match(text, /There was no recent price/)
  assert.match(text, /It lost \$2\.00B that year/)
  assert.match(text, /price history wasn’t available/)
  assert.match(text, /Recent filings\. The list didn’t load/)
  assert.match(text, /No source gave one/)
  assert.doesNotMatch(text, /\$120|Finnhub|NaN|null|undefined|Infinity/)
})

test('a likely split and disputed prices leave the chart and its change out', () => {
  const split = buildMemo({ detail: stock({ history: days([400, 100, 101]) }), now, filings: [] })
  assert.match(section(split, 'Price') ?? '', /usually means a stock split/)
  assert.doesNotMatch(section(split, 'In short') ?? '', /fallen/)
  assert.doesNotMatch(memoHtml(split), /<svg/)
  const disputed = buildMemo({ detail: stock({ history: [], disputed: true }), now, filings: [] })
  assert.match(section(disputed, 'Price') ?? '', /sources disagree/)
})

test('a Canadian stock names its currency and what Ticker lacks', () => {
  const detail = stock({ symbol: 'RY.TRT', currency: 'CAD', quote: null, annual: null })
  const memo = buildMemo({ detail, now, filings: null })
  assert.equal(memo.title, 'Royal Bank of Canada (RY)')
  assert.match(section(memo, 'In short') ?? '', /\$110\.00 CAD on Dec 20, 2026/)
  assert.match(section(memo, 'What this memo leaves out') ?? '', /none for Canadian stocks/)
  assert.doesNotMatch(memoText(memo), /The list didn’t load|KEY FIGURES/)
})

test('a thesis goes in only when it is passed, and hidden ones never do', () => {
  assert.equal(section(buildMemo({ detail: stock(), now, filings: [] }), 'My view'), undefined)
  const mine = section(
    buildMemo({ detail: stock(), now, filings: [], thesis: thesis() }),
    'My view',
  )
  assert.match(mine ?? '', /I expect the price to rise over 90 days\. My target is \$130\.00/)
  assert.match(mine ?? '', /cost \$100\.00\. The price has risen 20\.0% since/)
  assert.match(mine ?? '', /I own it\./)

  const older = thesis({ id: 'old', createdAt: '2026-11-01T15:00:00Z' })
  const resolution = {
    resolvedAt: '2026-12-20T15:00:00Z',
    exitPrice: 90,
    exitAt: '2026-12-20T15:00:00Z',
    returnPct: -10,
    outcome: 'missed' as const,
    reason: 'It fell.',
  }
  assert.equal(memoThesis([older, thesis()], 'AAPL')?.id, 'a')
  // An open one comes before a newer finished one, which still counts when it is all there is.
  assert.equal(memoThesis([older, thesis({ resolution })], 'AAPL')?.id, 'old')
  const ended = memoThesis([thesis({ resolution })], 'AAPL')
  assert.match(
    section(buildMemo({ detail: stock(), now, filings: [], thesis: ended }), 'My view') ?? '',
    /How it ended on Dec 20, 2026: Missed\. It fell\./,
  )
  assert.equal(
    memoThesis([thesis({ hidden: true }), thesis({ assetId: 'MSFT' })], 'AAPL'),
    undefined,
  )
})

test('filings repeat only on different days, and none at all is said', () => {
  const twice = [
    filing('Results'),
    filing('Results'),
    { ...filing('Results'), filedAt: '2026-11-02' },
  ]
  const memo = buildMemo({ detail: stock(), now, filings: twice })
  assert.equal(
    section(memo, 'Latest official filings'),
    'Results (8-K) | Dec 1, 2026 | Results (8-K) | Nov 2, 2026',
  )
  const none = buildMemo({ detail: stock(), now, filings: [] })
  assert.match(section(none, 'What this memo leaves out') ?? '', /none in the last 120 days/)
})

test('text from outside cannot become markup in the PDF', () => {
  const bad = `<img src=x onerror="alert('1')"> & more`
  const own = thesis()
  own.versions[0].summary = `${bad}<script>alert(2)</script>`
  const html = memoHtml(buildMemo({ detail: stock(), now, filings: [filing(bad)], thesis: own }))
  assert.doesNotMatch(html, /<img|<script/)
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(&#39;1&#39;\)&quot;&gt; &amp; more/)
  // The printer has no network to rely on, and a memo must not call anyone.
  assert.doesNotMatch(html, /(src|href)=["']|url\(|@import/)
})

test('the PDF and the text hold the same facts', () => {
  const memo = buildMemo({ detail: stock(), now, filings: [filing('Results')], thesis: thesis() })
  const plain = memoHtml(memo).replaceAll('&#39;', "'").replaceAll('&amp;', '&')
  const text = memoText(memo)
  for (const { title, lines = [], table, note } of memo.blocks) {
    for (const x of [...lines, ...(note ? [note] : []), ...(table?.rows.flat() ?? [])]) {
      assert.ok(plain.includes(x), `PDF lacks ${x}`)
      assert.ok(text.includes(x), `Text lacks ${x}`)
    }
    assert.ok(text.includes(title.toUpperCase()))
  }
  assert.match(memoFile('AAPL', now), /^Apple memo 2026-12-22\.pdf$/)
})
