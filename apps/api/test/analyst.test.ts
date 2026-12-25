import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createAnalyst,
  isAdviceRequest,
  isForecastClaim,
  resolveEntities,
  resolveEntity,
  validateGroundedClaims,
} from '../src/analyst.js'
import { createApi } from '../src/app.js'
import { config } from '../src/config.js'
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

test('multi-entity comparison, lowercase OpenAI env key, F-11 community summary, and F-17 thesis check', async (t) => {
  // Lowercase openai_api_key and gemini_api_key are accepted cleanly in config.
  const cfg = config({ openai_api_key: 'sk-fixture-lower' })
  assert.equal(cfg.openai_api_key, 'sk-fixture-lower')

  const pair = resolveEntities({ text: 'Compare $AAPL vs $MSFT margins and FCF' })
  assert.deepEqual(
    pair.map((p) => p.id),
    ['AAPL', 'MSFT'],
  )

  let llmCalls = 0
  const research = makeFixtureResearch()
  const analyst = createAnalyst({
    config: { openaiKey: 'sk-fixture-secret', openaiModel: 'gpt-4.1-mini' },
    research,
    clock: () => now,
    fetcher: async (url, init) => {
      llmCalls++
      assert.equal(String(url), 'https://api.openai.com/v1/chat/completions')
      const body = JSON.parse(String(init?.body ?? '{}')) as { messages: { content: string }[] }
      const sys = body.messages[0]?.content ?? ''
      if (sys.includes('community intelligence')) {
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  overview: 'Members debate Apple margin durability vs valuation.',
                  bullishCase: [
                    {
                      point: 'Services growth expands gross margin.',
                      authors: ['alice', 'ghost_user'],
                      citationIds: ['C2', 'FAKE'],
                    },
                  ],
                  bearishCase: [
                    {
                      point: 'Hardware cycle risks multiple compression.',
                      authors: ['bob'],
                      citationIds: ['C1'],
                    },
                  ],
                  contestedClaims: [
                    {
                      claim: 'Gross margin is above 45%',
                      status: 'Supported by FY2026 10-K (46.0%)',
                      authors: ['alice'],
                      citationIds: ['C2'],
                    },
                  ],
                  unansweredQuestions: ['How will CapEx trend next year?'],
                }),
              },
            },
          ],
        })
      }
      if (sys.includes('thesis evidence monitor')) {
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  verdict: 'supports',
                  invalidationStatus: 'intact',
                  summary:
                    'Latest price and 46% gross margin remain aligned with the bullish thesis.',
                  signals: [
                    {
                      stance: 'supports',
                      text: 'AAPL trades +10.00% above the $200 entry anchor.',
                      isNew: true,
                      citationIds: ['C1', 'FAKE'],
                    },
                    {
                      stance: 'weakens',
                      text: 'Uncited hallucinated signal must be dropped',
                      isNew: true,
                      citationIds: ['FAKE'],
                    },
                  ],
                  watchNext: ['Next quarterly gross margin disclosure'],
                }),
              },
            },
          ],
        })
      }
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Side-by-side comparison grounded in audited SEC figures.',
                claims: [
                  {
                    type: 'fact',
                    text: 'AAPL reported $400.0B annual revenue.',
                    citationIds: ['C2'],
                  },
                ],
              }),
            },
          },
        ],
      })
    },
  })
  const api = createApi(undefined, undefined, undefined, undefined, research, analyst)
  t.after(() => api.close())

  // Multi-asset comparison merges both symbols into one grounded response.
  const cmp = await api.inject({
    method: 'POST',
    url: '/v1/ai/research',
    payload: {
      question: 'Compare AAPL vs MSFT margins',
      history: [{ question: 'Check AAPL', summary: 'AAPL revenue was $400B.' }],
    },
  })
  assert.equal(cmp.statusCode, 200)
  assert.equal(cmp.json().subject.label, 'AAPL vs MSFT')
  assert.equal(cmp.json().engine, 'openai')
  assert.doesNotMatch(cmp.body, /sk-fixture-secret/)

  // F-11 Community summary strips hallucinated handles & citations and caches repeat calls.
  const commPayload = {
    symbol: 'AAPL',
    comments: [
      {
        id: 1,
        username: 'alice',
        body: 'Long AAPL, gross margin is 46%.',
        disclosure: 'long',
        ups: 5,
      },
      {
        id: 2,
        username: 'bob',
        body: 'Valuation multiple looks stretched.',
        disclosure: 'short',
        ups: 2,
      },
    ],
  }
  const c1 = await api.inject({
    method: 'POST',
    url: '/v1/ai/community-summary',
    payload: commPayload,
  })
  assert.equal(c1.statusCode, 200)
  const comm = c1.json()
  assert.equal(comm.engine, 'openai')
  assert.equal(comm.commentCount, 2)
  assert.equal(comm.participantCount, 2)
  assert.deepEqual(comm.bullishCase[0].authors, ['alice'])
  assert.deepEqual(comm.bullishCase[0].citationIds, ['C2'])

  const callsBeforeCache = llmCalls
  const c2 = await api.inject({
    method: 'POST',
    url: '/v1/ai/community-summary',
    payload: commPayload,
  })
  assert.equal(c2.json().cached, true)
  assert.equal(llmCalls, callsBeforeCache)

  // F-17 Thesis check computes deterministic move/target gap, drops uncited signals, and caches.
  const thesisPayload = {
    assetKind: 'USD',
    assetId: 'AAPL',
    symbol: 'AAPL',
    direction: 'bullish',
    summary: 'Services mix keeps gross margin above 45%.',
    invalidation: 'Gross margin drops below 43%',
    entryPrice: 200,
    targetPrice: 242,
    createdAt: '2026-10-01T00:00:00Z',
  }
  const t1 = await api.inject({
    method: 'POST',
    url: '/v1/ai/thesis-check',
    payload: thesisPayload,
  })
  assert.equal(t1.statusCode, 200)
  const thesisRes = t1.json()
  assert.equal(thesisRes.verdict, 'supports')
  assert.equal(thesisRes.invalidationStatus, 'intact')
  assert.equal(thesisRes.signals.length, 1)
  assert.deepEqual(thesisRes.signals[0].citationIds, ['C1'])
  assert.equal(thesisRes.calculations[0].label, 'Move vs. entry')
  assert.equal(thesisRes.calculations[0].value, '+10.00%')
  assert.equal(thesisRes.calculations[1].label, 'Gap to target')
  assert.equal(thesisRes.calculations[1].value, '+10.00%')

  const t2 = await api.inject({
    method: 'POST',
    url: '/v1/ai/thesis-check',
    payload: thesisPayload,
  })
  assert.equal(t2.json().cached, true)
})
