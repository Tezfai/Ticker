import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createAnalyst,
  isAdviceRequest,
  isForecastClaim,
  resolveEntity,
  validateGroundedClaims,
} from '../src/analyst.js'
import { createApi } from '../src/app.js'
import { createResearch } from '../src/research.js'

const now = Date.parse('2026-12-24T18:00:00Z')

function makeFixtureResearch() {
  return createResearch(
    { finn: 'finn-key', contact: 'fixture@example.invalid' },
    async (url) => {
      const target = String(url)
      if (target.includes('finnhub.io')) {
        return Response.json({ c: 220, pc: 215, o: 216, dp: 2.33, t: now / 1000 })
      }
      if (target.includes('data.sec.gov/api/xbrl/companyfacts')) {
        return Response.json({
          cik: 320193,
          facts: {
            'us-gaap': {
              Revenues: {
                units: {
                  USD: [
                    {
                      form: '10-K',
                      start: '2024-10-01',
                      end: '2025-09-30',
                      filed: '2025-11-01',
                      val: 380_000_000_000,
                      accn: '0000320193-25-000100',
                    },
                    {
                      form: '10-K',
                      start: '2025-10-01',
                      end: '2026-09-30',
                      filed: '2026-11-01',
                      val: 400_000_000_000,
                      accn: '0000320193-26-000100',
                    },
                  ],
                },
              },
              GrossProfit: {
                units: {
                  USD: [
                    {
                      form: '10-K',
                      start: '2025-10-01',
                      end: '2026-09-30',
                      filed: '2026-11-01',
                      val: 184_000_000_000,
                      accn: '0000320193-26-000100',
                    },
                  ],
                },
              },
              NetIncomeLoss: {
                units: {
                  USD: [
                    {
                      form: '10-K',
                      start: '2025-10-01',
                      end: '2026-09-30',
                      filed: '2026-11-01',
                      val: 100_000_000_000,
                      accn: '0000320193-26-000100',
                    },
                  ],
                },
              },
              WeightedAverageNumberOfDilutedSharesOutstanding: {
                units: {
                  shares: [
                    {
                      form: '10-K',
                      start: '2025-10-01',
                      end: '2026-09-30',
                      filed: '2026-11-01',
                      val: 15_000_000_000,
                      accn: '0000320193-26-000100',
                    },
                  ],
                },
              },
            },
          },
        })
      }
      throw new Error('Unexpected fetch')
    },
    () => now,
  )
}

test('entity resolution, policy guards and citation validator enforce grounding boundaries', () => {
  assert.equal(resolveEntity({ text: 'How did $NVDA perform?' }).id, 'NVDA')
  assert.equal(resolveEntity({ text: 'Check bitcoin trend' }).id, 'bitcoin')
  assert.equal(resolveEntity({ eventId: '0000320193-26-000100' }).kind, 'event')
  assert.equal(isAdviceRequest('Should I buy AAPL with my salary?'), true)
  assert.equal(isAdviceRequest('Summarize Apple audited revenue'), false)
  assert.equal(isForecastClaim('AAPL will reach $300 next year'), true)
  assert.equal(isForecastClaim('Apple gross margin is 46%'), false)

  const validated = validateGroundedClaims(
    [
      { type: 'fact', text: 'Cited fact', citationIds: ['C1', 'C99'] },
      { type: 'fact', text: 'Uncited hallucinated fact', citationIds: ['C99'] },
      { type: 'forecast', text: 'Scenario outlook', citationIds: [], assumptions: ['10% growth'] },
    ],
    new Set(['C1']),
  )
  assert.equal(validated.length, 2)
  assert.deepEqual(validated[0].citationIds, ['C1'])
  assert.equal(validated[1].type, 'forecast')
})

test('analyst coalesces & caches fast LLM calls, refuses advice and degrades cleanly on failure', async (t) => {
  let llmCalls = 0
  const research = makeFixtureResearch()
  const analyst = createAnalyst({
    config: { geminiKey: 'fixture-gemini-secret', geminiModel: 'gemini-2.5-flash' },
    research,
    clock: () => now,
    fetcher: async (url) => {
      llmCalls++
      assert.ok(String(url).includes('generativelanguage.googleapis.com'))
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary: 'Apple reported $400.0B in FY2026 revenue with 46.0% gross margin.',
                    claims: [
                      {
                        type: 'fact',
                        text: 'FY2026 audited revenue was $400.0B (+5.26% YoY).',
                        citationIds: ['C2', 'FAKE99'],
                      },
                      {
                        type: 'fact',
                        text: 'Dropped uncited claim',
                        citationIds: ['FAKE99'],
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      })
    },
  })
  const api = createApi(undefined, undefined, undefined, undefined, research, analyst)
  t.after(() => api.close())

  // Advice query is blocked locally with zero LLM calls.
  const advice = await api.inject({
    method: 'POST',
    url: '/v1/ai/research',
    payload: { question: 'Should I buy AAPL with my salary?', symbol: 'AAPL' },
  })
  assert.equal(advice.statusCode, 200)
  assert.equal(llmCalls, 0)
  assert.equal(advice.json().model, 'ticker-policy-guard')

  // Concurrent identical research calls coalesce into a single LLM call and strip fake citations.
  const [r1, r2] = await Promise.all([
    api.inject({
      method: 'POST',
      url: '/v1/ai/research',
      payload: { question: 'Summarize AAPL latest SEC margins', symbol: 'AAPL' },
    }),
    api.inject({
      method: 'POST',
      url: '/v1/ai/research',
      payload: { question: 'Summarize AAPL latest SEC margins', symbol: 'AAPL' },
    }),
  ])
  assert.equal(r1.statusCode, 200)
  assert.equal(r2.statusCode, 200)
  assert.equal(llmCalls, 1)
  assert.doesNotMatch(r1.body, /fixture-gemini-secret/)
  assert.equal(r1.json().engine, 'gemini')
  assert.equal(r1.json().claims.length, 1)
  assert.deepEqual(r1.json().claims[0].citationIds, ['C2'])

  // Repeat call hits response cache with zero extra LLM calls.
  const r3 = await api.inject({
    method: 'POST',
    url: '/v1/ai/research',
    payload: { question: 'Summarize AAPL latest SEC margins', symbol: 'AAPL' },
  })
  assert.equal(llmCalls, 1)
  assert.equal(r3.json().cached, true)
})

test('F-10 fact-check verifies numeric SEC claims deterministically and classifies forecasts', async (t) => {
  const research = makeFixtureResearch()
  const analyst = createAnalyst({ config: {}, research, clock: () => now })
  const api = createApi(undefined, undefined, undefined, undefined, research, analyst)
  const off = createApi()
  t.after(() => api.close())
  t.after(() => off.close())

  const forecast = await api.inject({
    method: 'POST',
    url: '/v1/claims/fact-check',
    payload: { claim: 'AAPL will reach $300 next year', symbol: 'AAPL' },
  })
  assert.equal(forecast.statusCode, 200)
  assert.equal(forecast.json().verdict, 'forecast')

  const supported = await api.inject({
    method: 'POST',
    url: '/v1/claims/fact-check',
    payload: { claim: 'Apple gross margin is 46%', symbol: 'AAPL' },
  })
  assert.equal(supported.json().verdict, 'supported')
  assert.ok(supported.json().citations.length >= 1)

  const contradicted = await api.inject({
    method: 'POST',
    url: '/v1/claims/fact-check',
    payload: { claim: 'Apple revenue is $150B', symbol: 'AAPL' },
  })
  assert.equal(contradicted.json().verdict, 'contradicted')

  assert.equal(
    (
      await api.inject({
        method: 'POST',
        url: '/v1/ai/research',
        payload: { question: 'hi' },
      })
    ).statusCode,
    400,
  )
  assert.equal(
    (
      await off.inject({
        method: 'POST',
        url: '/v1/ai/research',
        payload: { question: 'Summarize AAPL' },
      })
    ).statusCode,
    404,
  )
})
