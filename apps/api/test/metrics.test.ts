import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAnalyst } from '../src/analyst.js'
import { createApi } from '../src/app.js'
import { createMetrics, percentile } from '../src/metrics.js'
import { createResearch } from '../src/research.js'

const now = Date.parse('2026-12-25T16:00:00Z')

test('percentile computes exact p50 and p95 bounds cleanly', () => {
  assert.equal(percentile([], 50), null)
  assert.equal(percentile([10, 20, 30, 40, 50], 50), 30)
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 100], 95), 100)
})

test('GET /v1/metrics tracks HTTP latency, AI cache savings, and blocked hallucinations', async (t) => {
  const metrics = createMetrics(() => now)
  const research = createResearch(
    { finn: 'finn-key' },
    async () => Response.json({ c: 220, pc: 215, o: 216, dp: 2.33, t: now / 1000 }),
    () => now,
  )
  const analyst = createAnalyst({
    config: { openaiKey: 'sk-fixture-metrics', openaiModel: 'gpt-4.1-mini' },
    research,
    metrics,
    clock: () => now,
    fetcher: async () =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'AAPL is trading at $220.',
                claims: [
                  { type: 'fact', text: 'AAPL price is $220.', citationIds: ['C1', 'FAKE'] },
                ],
              }),
            },
          },
        ],
      }),
  })
  const api = createApi(
    undefined,
    undefined,
    undefined,
    undefined,
    research,
    analyst,
    undefined,
    metrics,
  )
  t.after(() => api.close())

  // Generate normal HTTP, advice refusal, live LLM call (with 1 blocked citation), and cached hit.
  await api.inject({ method: 'GET', url: '/health' })
  await api.inject({
    method: 'POST',
    url: '/v1/ai/research',
    payload: { question: 'Should I buy AAPL with my salary?', symbol: 'AAPL' },
  })
  await api.inject({
    method: 'POST',
    url: '/v1/ai/research',
    payload: { question: 'Summarize AAPL latest price', symbol: 'AAPL' },
  })
  await api.inject({
    method: 'POST',
    url: '/v1/ai/research',
    payload: { question: 'Summarize AAPL latest price', symbol: 'AAPL' },
  })

  const res = await api.inject({ method: 'GET', url: '/v1/metrics' })
  assert.equal(res.statusCode, 200)
  const snap = res.json()
  assert.equal(snap.coverage.trackedInstruments, 83)
  assert.equal(snap.requests.total, 4)
  assert.equal(snap.requests.errors, 0)
  assert.equal(snap.ai.totalRuns, 3)
  assert.equal(snap.ai.liveLlmCalls, 1)
  assert.equal(snap.ai.cacheHits, 1)
  assert.equal(snap.ai.adviceRefused, 1)
  assert.equal(snap.ai.llmCallsSaved, 2)
  assert.equal(snap.ai.safetyBlocks.hallucinatedCitations, 1)
  assert.ok(snap.endpoints.some((e: { route: string }) => e.route === 'POST /v1/ai/research'))
})
