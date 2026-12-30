import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApi } from '../src/app.js'
import { parseFinnhub } from '../src/news.js'
import { annualFacts, createResearch, dailyBars, instruments } from '../src/research.js'
import { createShelf, dailyEntry } from '../src/shelf.js'

const daily = {
  'Meta Data': { '2. Symbol': 'AAPL' },
  'Time Series (Daily)': {
    '2026-11-27': { '1. open': '102', '2. high': '111', '3. low': '99', '4. close': '103' },
    '2026-11-26': { '1. open': '100', '2. high': '99', '3. low': '50', '4. close': '90' },
  },
}
const base = {
  val: 20,
  form: '10-K',
  filed: '2026-10-28',
  end: '2026-09-30',
  accn: '0000320193-26-000111',
}

test('SEC facts match issuer, fiscal period and accession and exclude quarterly flow values', () => {
  const input = {
    cik: 320193,
    facts: {
      'us-gaap': {
        Assets: { units: { USD: [base] } },
        Liabilities: {
          units: { USD: [{ ...base, filed: '2026-10-26', accn: '0000320193-26-000110' }] },
        },
        NetIncomeLoss: {
          units: {
            USD: [
              { ...base, start: '2026-07-01' },
              { ...base, val: -30, start: '2025-10-01' },
            ],
          },
        },
      },
    },
  }
  const report = annualFacts(input, 320193)
  assert.deepEqual(report?.rows, [
    { label: 'Assets', value: 20 },
    { label: 'Net income', value: -30 },
  ])
  assert.ok(report?.url.startsWith('https://www.sec.gov/Archives/edgar/data/320193/'))
  assert.equal(report?.history.length, 1)
  assert.equal(report?.history[0].metrics.assets, 20)
  assert.equal(report?.history[0].metrics.netIncome, -30)
  assert.throws(() => annualFacts(input, 123))
})

test('annualFacts extracts up to five chronological fiscal years with extended metrics and diluted shares', () => {
  const years = [2021, 2022, 2023, 2024, 2025, 2026]
  const makeFlow = (year: number, val: number) => ({
    form: '10-K',
    start: `${year - 1}-10-01`,
    end: `${year}-09-30`,
    filed: `${year}-11-01`,
    val,
    accn: `0000320193-${String(year).slice(-2)}-000100`,
  })
  const makeInstant = (year: number, val: number) => ({
    form: '10-K',
    end: `${year}-09-30`,
    filed: `${year}-11-01`,
    val,
    accn: `0000320193-${String(year).slice(-2)}-000100`,
  })
  const input = {
    cik: 320193,
    facts: {
      'us-gaap': {
        Revenues: { units: { USD: years.map((y, i) => makeFlow(y, 100 + i * 20)) } },
        GrossProfit: { units: { USD: years.map((y, i) => makeFlow(y, 45 + i * 10)) } },
        NetIncomeLoss: { units: { USD: years.map((y, i) => makeFlow(y, 25 + i * 5)) } },
        NetCashProvidedByUsedInOperatingActivities: {
          units: { USD: years.map((y, i) => makeFlow(y, 30 + i * 6)) },
        },
        PaymentsToAcquirePropertyPlantAndEquipment: {
          units: { USD: years.map((y) => makeFlow(y, 8)) },
        },
        CashAndCashEquivalentsAtCarryingValue: {
          units: { USD: years.map((y) => makeInstant(y, 50)) },
        },
        Assets: { units: { USD: years.map((y) => makeInstant(y, 300)) } },
        WeightedAverageNumberOfDilutedSharesOutstanding: {
          units: { shares: years.map((y) => makeFlow(y, 10)) },
        },
      },
    },
  }
  const report = annualFacts(input, 320193)
  assert.ok(report)
  assert.equal(report.history.length, 5)
  assert.deepEqual(
    report.history.map((h) => h.end.slice(0, 4)),
    ['2022', '2023', '2024', '2025', '2026'],
  )
  const latest = report.history[4]
  assert.equal(latest.metrics.revenue, 200)
  assert.equal(latest.metrics.grossProfit, 95)
  assert.equal(latest.metrics.capex, 8)
  assert.equal(latest.metrics.cash, 50)
  assert.equal(latest.metrics.dilutedShares, 10)
})

test('annualFacts ranks tags, fills only what follows from reported figures and leaves the rest out', () => {
  const year = { form: '10-K', start: '2025-01-01', end: '2025-12-31', filed: '2026-02-01' }
  const flow = (...values: number[]) =>
    values.map((val) => ({ ...year, val, accn: '0000000001-26-000001' }))
  const read = (facts: Record<string, [unit: string, ...values: number[]]>) =>
    annualFacts(
      {
        cik: 1,
        facts: {
          'us-gaap': Object.fromEntries(
            Object.entries({ NetIncomeLoss: ['USD', 5], ...facts }).map(([tag, [unit, ...v]]) => [
              tag,
              { units: { [unit]: flow(...(v as number[])) } },
            ]),
          ),
        },
      },
      1,
    )?.history[0].metrics

  // Total revenue and its contract part differ, and the total wins.
  const store = read({
    Revenues: ['USD', 103],
    RevenueFromContractWithCustomerExcludingAssessedTax: ['USD', 100],
    CostOfRevenue: ['USD', 63],
    PaymentsToAcquireProductiveAssets: ['USD', 7],
  })
  assert.equal(store?.revenue, 103)
  assert.equal(store?.grossProfit, 40)
  assert.equal(store?.capex, 7)
  // A tag that contradicts itself gives way to the next one.
  const two = read({
    Revenues: ['USD', 90, 91],
    RevenueFromContractWithCustomerExcludingAssessedTax: ['USD', 100],
  })
  assert.equal(two?.revenue, 100)
  // Reported gross profit is never replaced.
  assert.equal(
    read({ Revenues: ['USD', 100], CostOfRevenue: ['USD', 60], GrossProfit: ['USD', 38] })
      ?.grossProfit,
    38,
  )
  // Equal earnings per share mean equal share counts. Otherwise the count stays unknown.
  const shares = (diluted: number) =>
    read({
      WeightedAverageNumberOfSharesOutstandingBasic: ['shares', 10],
      EarningsPerShareBasic: ['USD/shares', 0.51],
      EarningsPerShareDiluted: ['USD/shares', diluted],
    })
  assert.equal(shares(0.51)?.dilutedShares, 10)
  assert.equal(shares(0.5)?.dilutedShares, undefined)
  assert.ok(!('cost' in (store ?? {})) && !('basicShares' in (shares(0.51) ?? {})))
})

test('a company that moved registration keeps the yearly figures of its old one', async () => {
  const asked: string[] = []
  const flow = {
    form: '10-K',
    start: '2025-01-01',
    end: '2025-12-31',
    filed: '2026-02-01',
    val: 100,
    accn: '0000000001-26-000001',
  }
  const read = (moved: boolean) =>
    createResearch({ contact: 'fixture@example.com' }, async (url) => {
      const cik = Number(String(url).match(/CIK(\d{10})/)?.[1])
      asked.push(String(cik))
      if (cik === 2115436 && !moved) return new Response('', { status: 404 })
      const val = cik === 2115436 ? 200 : 100
      return Response.json({
        cik,
        facts: { 'us-gaap': { Revenues: { units: { USD: [{ ...flow, val }] } } } },
      })
    }).annual('XOM')
  assert.equal((await read(false))?.history[0].metrics.revenue, 100)
  assert.deepEqual(asked, ['2115436', '34088'])
  // Its first annual report under the new registration takes over.
  assert.equal((await read(true))?.history[0].metrics.revenue, 200)
  assert.equal(asked.length, 3)
})

test('daily bars reject impossible candles and symbol swaps', () => {
  assert.deepEqual(dailyBars(daily, 'AAPL'), [
    { date: '2026-11-27', open: 102, high: 111, low: 99, close: 103 },
  ])
  assert.throws(() => dailyBars(daily, 'SHOP.TRT'))
  assert.equal(new Set(instruments).size, 33)
})

test('research checks prices internally, keeps vendor secrets private and shares cached reads', async (t) => {
  let calls = 0
  const read = createResearch(
    { alpha: 'secret-fixture', finn: 'secret-fixture', twelve: 'secret-fixture' },
    async (url, init) => {
      calls++
      const host = new URL(String(url)).hostname
      if (host === 'www.alphavantage.co') return Response.json(daily)
      if (host === 'api.twelvedata.com') {
        assert.equal(new Headers(init?.headers).get('Authorization'), 'apikey secret-fixture')
        return Response.json({
          meta: { symbol: 'AAPL' },
          values: [{ datetime: '2026-11-27', close: 999 }],
        })
      }
      throw new Error('secret-fixture')
    },
  )
  const api = createApi(undefined, undefined, undefined, undefined, read)
  t.after(() => api.close())
  const [a, b] = await Promise.all([
    api.inject('/v1/research/AAPL'),
    api.inject('/v1/research/AAPL'),
  ])
  assert.equal(calls, 3)
  assert.equal(a.statusCode, 200)
  assert.equal(a.body, b.body)
  assert.deepEqual(a.json().history, [])
  assert.equal(a.json().disputed, true)
  assert.doesNotMatch(a.body, /secret-fixture|999/)
  assert.equal((await api.inject('/v1/research/UNKNOWN')).statusCode, 404)
})
test('daily prices survive a restart, spare the daily allowance and stand in while downloads fail', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'ticker-shelf-'))
  t.after(() => rmSync(folder, { recursive: true }))
  const file = join(folder, 'markets', 'daily.json')
  const hour = 3_600_000
  let now = Date.parse('2026-11-28T12:00:00Z')
  let calls = 0
  let works = true
  const start = () =>
    createResearch(
      { alpha: 'fixture' },
      async () => {
        calls++
        return Response.json(works ? daily : { Information: 'limit reached' })
      },
      () => now,
      createShelf(file, dailyEntry),
    )
  const bars = (await start()('AAPL')).history
  assert.equal(bars.length, 1)
  assert.deepEqual((await start()('AAPL')).history, bars)
  assert.equal(calls, 1)

  // Six hours after the download, not six hours after the restart.
  now += 5 * hour
  const running = start()
  await running('AAPL')
  now += 2 * hour
  works = false
  assert.deepEqual((await running('AAPL')).history, bars)
  assert.equal(calls, 2)
  now += hour / 2
  await running('AAPL')
  assert.equal(calls, 2)
  now += hour
  await running('AAPL')
  assert.equal(calls, 3)

  writeFileSync(file, '{"AAPL":{"at":1,"bars":[{"date":"2026-11-27","close":-4}]},')
  assert.deepEqual((await start()('AAPL')).history, [])
})
test('FX can use daily Bank of Canada observations without a vendor key', async () => {
  const read = createResearch({}, async () =>
    Response.json({ observations: [{ d: '2026-11-27', FXUSDCAD: { v: '1.42' } }] }),
  )
  assert.deepEqual((await read('USDCAD')).history, [{ date: '2026-11-27', close: 1.42 }])
})

test('the USD list only reads quotes, deduplicates tabs and shares cached data with detail', async (t) => {
  const calls: string[] = []
  const now = Date.parse('2026-11-27T18:00:00Z')
  const research = createResearch(
    { finn: 'fixture-key' },
    async (url, options) => {
      const target = new URL(String(url))
      if (target.hostname !== 'finnhub.io' || target.pathname !== '/api/v1/quote') throw new Error()
      assert.equal(new Headers(options?.headers).get('X-Finnhub-Token'), 'fixture-key')
      const symbol = target.searchParams.get('symbol') ?? ''
      calls.push(symbol)
      if (symbol === 'MSFT') throw new Error('fixture-key')
      return Response.json({
        c: 101,
        pc: 100,
        o: symbol === 'NVDA' ? 0 : 99,
        l: 98,
        h: symbol === 'NVDA' ? 100 : 105,
        dp: 1,
        t: now / 1000 + (symbol === 'META' ? 120 : 0),
      })
    },
    () => now,
  )
  const api = createApi(undefined, undefined, undefined, undefined, research)
  t.after(() => api.close())
  const url = '/v1/markets/USD'
  assert.equal((await api.inject('/v1/markets/unknown')).statusCode, 404)
  const [first, second] = await Promise.all([api.inject(url), api.inject(url)])
  assert.equal(first.statusCode, 200)
  assert.equal(first.headers['cache-control'], 'private, no-store')
  assert.equal(first.body, second.body)
  assert.doesNotMatch(first.body, /fixture-key|MSFT|META/)
  const { rows } = first.json()
  assert.equal(rows.length, 22)
  assert.deepEqual(rows[0].trend, [100, 99, 101])
  assert.deepEqual(rows[1].trend, [100, 101])
  assert.ok(!('range' in rows[0]))
  assert.equal((await research('AAPL')).quote?.price, 101)
  assert.equal(new Set(calls).size, 24)
  assert.equal(calls.length, 24)
})

test('US session lines append real ticks, replace same-time corrections and reset on a new trading date', async () => {
  let now = Date.parse('2026-11-27T15:30:00Z')
  let tick = now
  let price = 101
  const read = createResearch(
    { finn: 'fixture' },
    async () => Response.json({ pc: 100, o: 99, c: price, dp: 1, t: tick / 1000, h: 105, l: 92 }),
    () => now,
  )
  const line = async () => (await read('AAPL')).quote?.trend
  assert.deepEqual(await line(), [100, 99, 101])
  now += 300000
  price = 102
  assert.deepEqual(await line(), [100, 99, 102])
  for (let i = 0; i < 31; i++) {
    now += 300000
    tick = now
    price++
    await line()
  }
  assert.deepEqual(
    await line(),
    Array.from({ length: 30 }, (_, i) => 104 + i),
  )
  now += 300000
  tick -= 300000
  assert.equal(await line(), undefined)
  now += 3 * 86400000
  tick = now
  price = 103
  assert.deepEqual(await line(), [100, 99, 103])
})

test('the FX list compares consecutive daily rates, with no change for a lone observation', async () => {
  const read = createResearch({}, async (url) => {
    const id = new URL(String(url)).pathname.split('/').at(-2) ?? ''
    return Response.json({
      observations: [
        { d: '2026-11-27', [id]: { v: '1.5' } },
        ...(id === 'FXUSDCAD' ? [{ d: '2026-11-26', [id]: { v: '1.2' } }] : []),
      ],
    })
  })
  const result = await read.list('FX')
  assert.equal(result.source, 'Bank of Canada')
  assert.equal(result.rows.length, 3)
  assert.ok(Math.abs((result.rows[0].change ?? 0) - 25) < 1e-10)
  assert.equal(result.rows[1].change, null)
})

test('empty stock lists return a clean outage and production without research stays closed', async (t) => {
  const api = createApi(undefined, undefined, undefined, undefined, createResearch({}))
  const off = createApi()
  t.after(() => api.close())
  t.after(() => off.close())
  assert.equal((await off.inject('/v1/markets/USD')).statusCode, 404)
  assert.equal((await api.inject('/v1/markets/CAD')).statusCode, 503)
  assert.equal((await api.inject('/v1/markets/USD')).statusCode, 503)
})

test('Finnhub news rejects unknown hosts and strips tracking parameters', () => {
  const now = Date.now()
  const row = {
    datetime: Math.floor(now / 1000),
    headline: 'Example headline',
    url: 'https://www.coindesk.com/markets/test?tracking=1',
  }
  const articles = parseFinnhub([row, { ...row, url: 'https://unknown.example/markets/news' }], now)
  assert.equal(articles.length, 1)
  assert.equal(articles[0].url, 'https://www.coindesk.com/markets/test')
})
