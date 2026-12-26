import assert from 'node:assert/strict'
import test from 'node:test'
import { createAlertRule } from '../src/alerts'
import {
  bumpUsageCounter,
  computeResearchDimensions,
  decodeUsageCounters,
  emptyUsage,
  formatLatencyMs,
  parseApiMetrics,
} from '../src/metrics'
import { createThesis, resolveThesis } from '../src/theses'

const now = Date.parse('2026-12-25T16:00:00Z')

test('usage counters decode safely, increment immutably, and format latencies cleanly', () => {
  assert.deepEqual(decodeUsageCounters(null), emptyUsage)
  assert.deepEqual(decodeUsageCounters('bad-json'), emptyUsage)
  const decoded = decodeUsageCounters(
    JSON.stringify({ researchQueries: 4, factChecks: -2, citationsOpened: 7 }),
  )
  assert.equal(decoded.researchQueries, 4)
  assert.equal(decoded.factChecks, 0)
  assert.equal(decoded.citationsOpened, 7)

  const bumped = bumpUsageCounter(decoded, 'factChecks')
  assert.equal(bumped.factChecks, 1)
  assert.equal(decoded.factChecks, 0)

  assert.equal(formatLatencyMs(null), '—')
  assert.equal(formatLatencyMs(0.4), '<1 ms')
  assert.equal(formatLatencyMs(24), '24 ms')
  assert.equal(formatLatencyMs(2970), '2.97 s')
})

test('computeResearchDimensions builds F-07 rigor, calibration (retaining hidden losers), and monitoring', () => {
  const win = resolveThesis(
    createThesis(
      {
        assetKind: 'USD',
        assetId: 'AAPL',
        symbol: 'AAPL',
        currency: 'USD',
        direction: 'bullish',
        horizon: '7d',
        disclosure: 'long',
        summary: 'Services margin drives upside across the quarter',
        invalidation: 'Gross margin falls below 43%',
        entryPrice: 200,
        entryAt: '2026-12-01T12:00:00Z',
        entrySource: 'Finnhub',
      },
      't-1',
      Date.parse('2026-12-01T12:00:00Z'),
    ),
    220,
    '2026-12-10T12:00:00Z',
    Date.parse('2026-12-10T12:00:00Z'),
  )
  const hiddenLoss = {
    ...resolveThesis(
      createThesis(
        {
          assetKind: 'coin',
          assetId: 'bitcoin',
          symbol: 'BTC',
          currency: 'USD',
          direction: 'bullish',
          horizon: '7d',
          disclosure: 'none',
          summary: 'Breakout above resistance sustains through week',
          invalidation: 'Falls below 90k',
          entryPrice: 100000,
          entryAt: '2026-12-01T12:00:00Z',
          entrySource: 'CoinGecko',
        },
        't-2',
        Date.parse('2026-12-01T12:00:00Z'),
      ),
      92000,
      '2026-12-10T12:00:00Z',
      Date.parse('2026-12-10T12:00:00Z'),
    ),
    hidden: true,
  }
  const rule = createAlertRule(
    {
      assetKind: 'USD',
      assetId: 'AAPL',
      symbol: 'AAPL',
      currency: 'USD',
      kind: 'price_above',
      threshold: 250,
    },
    'a-1',
    now,
  )

  const dims = computeResearchDimensions({
    theses: [win, hiddenLoss],
    rules: [rule],
    deliveries: [],
    usage: {
      researchQueries: 4,
      factChecks: 3,
      communityBriefs: 2,
      thesisChecks: 2,
      screenerBriefs: 1,
      citationsOpened: 3,
    },
    watchlistSize: 8,
  })

  assert.equal(dims.evidenceRigor.level, 'Disciplined')
  assert.equal(dims.evidenceRigor.totalActions, 15)
  assert.equal(dims.calibration.hitRatePct, 50)
  assert.equal(dims.calibration.resolvedCount, 2)
  assert.equal(dims.monitoring.activeAlerts, 1)
  assert.equal(dims.monitoring.watchlistSize, 8)
})

test('parseApiMetrics validates live telemetry snapshot cleanly', () => {
  const snap = parseApiMetrics({
    asOf: '2026-12-25T16:00:00Z',
    uptimeSeconds: 120,
    coverage: { trackedInstruments: 83, coins: 50, usStocks: 24, canadianStocks: 6, fxPairs: 3 },
    requests: {
      total: 10,
      errors: 0,
      errorRatePct: 0,
      dataLatency: { count: 6, p50Ms: 12, p95Ms: 45 },
    },
    ai: {
      totalRuns: 4,
      liveLlmCalls: 2,
      cacheHits: 1,
      llmCallsSaved: 2,
      cacheHitRatePct: 25,
      citationsIssued: 14,
      adviceRefused: 1,
      safetyBlocks: { hallucinatedCitations: 2, hallucinatedAuthors: 1, hallucinatedSymbols: 0 },
      latency: {
        liveLlm: { count: 2, p50Ms: 2800, p95Ms: 3200 },
        cached: { count: 1, p50Ms: 1, p95Ms: 1 },
        deterministic: { count: 1, p50Ms: 1, p95Ms: 1 },
      },
    },
    endpoints: [{ route: 'GET /v1/screener', count: 3, errors: 0, p50Ms: 4, p95Ms: 8 }],
  })
  assert.equal(snap.coverage.trackedInstruments, 83)
  assert.equal(snap.ai.safetyBlocks.hallucinatedCitations, 2)
  assert.equal(snap.endpoints.length, 1)
})
