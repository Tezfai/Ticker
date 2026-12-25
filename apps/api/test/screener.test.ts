import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAnalyst } from '../src/analyst.js'
import { createApi } from '../src/app.js'
import { createResearch } from '../src/research.js'
import { computeStockScreenerRow, createScreener } from '../src/screener.js'

const now = Date.parse('2026-12-25T16:00:00Z')

test('computeStockScreenerRow derives deterministic margins, FCF yield, and valuation multiples', () => {
  const row = computeStockScreenerRow({
    symbol: 'AAPL',
    company: 'Apple Inc.',
    quote: { price: 200, change: 1.5, at: '2026-12-25T15:55:00Z' },
    annual: {
      end: '2026-09-30',
      url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/0000320193-26-000100-index.htm',
      history: [
        {
          end: '2025-09-30',
          filed: '2025-11-01',
          form: '10-K',
          url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019325000100/0000320193-25-000100-index.htm',
          metrics: { revenue: 350_000_000_000 },
        },
        {
          end: '2026-09-30',
          filed: '2026-11-01',
          form: '10-K',
          url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/0000320193-26-000100-index.htm',
          metrics: {
            revenue: 400_000_000_000,
            grossProfit: 200_000_000_000,
            operatingIncome: 120_000_000_000,
            netIncome: 100_000_000_000,
            operatingCashFlow: 130_000_000_000,
            capex: 10_000_000_000,
            dilutedShares: 15_000_000_000,
          },
        },
      ],
    },
    events: [
      { id: '0000320193-26-000090', form: '8-K', filedAt: '2026-12-01T12:00:00Z' },
      { id: '0000320193-26-000110', form: '10-Q', filedAt: '2026-12-20T12:00:00Z' },
    ],
  })

  assert.equal(row.marketCap, 3_000_000_000_000)
  assert.equal(row.pe, 30)
  assert.equal(row.ps, 7.5)
  assert.equal(row.fcf, 120_000_000_000)
  assert.equal(row.pfcf, 25)
  assert.equal(row.fcfYieldPct, 4)
  assert.equal(row.grossMarginPct, 50)
  assert.equal(row.operatingMarginPct, 30)
  assert.equal(row.netMarginPct, 25)
  assert.equal(Math.round((row.revenueYoYPct ?? 0) * 100) / 100, 14.29)
  assert.equal(row.recentEventCount, 2)
  assert.equal(row.latestFilingForm, '10-Q')
  assert.equal(row.latestEventId, '0000320193-26-000110')
})

test('screener route serves coverage cleanly and AI screener brief validates candidates & caches', async (t) => {
  const research = createResearch(
    { finn: 'finn-key' },
    async (url) => {
      const u = String(url)
      if (u.includes('finnhub.io')) {
        return Response.json({ c: 210, pc: 205, o: 206, dp: 2.44, t: now / 1000 })
      }
      throw new Error('Unexpected fetch')
    },
    () => now,
  )
  const screener = createScreener({ research, clock: () => now })

  let llmCalls = 0
  const analyst = createAnalyst({
    config: { openaiKey: 'sk-fixture-radar', openaiModel: 'gpt-4.1-mini' },
    research,
    clock: () => now,
    fetcher: async () => {
      llmCalls += 1
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                headline: 'AAPL and NVDA stand out on audited gross margins and cash conversion.',
                leaders: [
                  {
                    symbol: 'AAPL',
                    metricHighlight: 'Gross Mgn 48.8% · FCF Yield 3.6%',
                    rationale: 'High free cash flow conversion with steady revenue growth.',
                    citationId: 'C1',
                  },
                  {
                    symbol: 'HALLUCINATED',
                    metricHighlight: 'Fake 99%',
                    rationale: 'Must be stripped because it is outside the screened set.',
                    citationId: 'C99',
                  },
                ],
                tradeoffs: ['Higher growth names trade at steeper trailing earnings multiples.'],
                watchNext: ['Upcoming quarterly SEC 10-Q margin disclosures'],
              }),
            },
          },
        ],
      })
    },
  })

  const api = createApi(undefined, undefined, undefined, undefined, research, analyst, screener)
  const disabled = createApi()
  t.after(() => api.close())
  t.after(() => disabled.close())

  assert.equal((await disabled.inject({ method: 'GET', url: '/v1/screener' })).statusCode, 404)

  const snapRes = await api.inject({ method: 'GET', url: '/v1/screener' })
  assert.equal(snapRes.statusCode, 200)
  const snap = snapRes.json()
  assert.equal(snap.coverage.total, 24)
  assert.equal(snap.coverage.quotes, 24)
  assert.equal(snap.stocks.length, 24)

  const briefPayload = {
    screenTitle: 'High Margin',
    criteria: 'Gross Margin >= 50% and positive YoY revenue growth',
    candidates: [
      {
        symbol: 'AAPL',
        name: 'Apple Inc.',
        assetKind: 'USD',
        price: '$210.00',
        changePct: '+2.44%',
        metrics: [
          { label: 'Gross Mgn', value: '48.8%' },
          { label: 'FCF Yield', value: '3.6%' },
        ],
      },
      {
        symbol: 'NVDA',
        name: 'NVIDIA Corp.',
        assetKind: 'USD',
        price: '$140.00',
        changePct: '+3.10%',
        metrics: [{ label: 'Gross Mgn', value: '75.0%' }],
      },
    ],
  }

  const b1 = await api.inject({
    method: 'POST',
    url: '/v1/ai/screener-brief',
    payload: briefPayload,
  })
  assert.equal(b1.statusCode, 200)
  const brief = b1.json()
  assert.equal(brief.engine, 'openai')
  assert.equal(brief.leaders.length, 1)
  assert.equal(brief.leaders[0].symbol, 'AAPL')
  assert.equal(brief.leaders[0].citationId, 'C1')
  assert.doesNotMatch(b1.body, /sk-fixture-radar/)

  const b2 = await api.inject({
    method: 'POST',
    url: '/v1/ai/screener-brief',
    payload: briefPayload,
  })
  assert.equal(b2.json().cached, true)
  assert.equal(llmCalls, 1)
})
