import coinsCatalog from '@ticker/catalog/coins.json' with { type: 'json' }
import marketsCatalog from '@ticker/catalog/markets.json' with { type: 'json' }
import { issuers } from './filings.js'

export type LatencySummary = {
  count: number
  p50Ms: number | null
  p95Ms: number | null
}

export type EndpointMetric = {
  route: string
  count: number
  errors: number
  p50Ms: number | null
  p95Ms: number | null
}

export type MetricsSnapshot = {
  asOf: string
  uptimeSeconds: number
  coverage: {
    trackedInstruments: number
    coins: number
    usStocks: number
    canadianStocks: number
    fxPairs: number
  }
  requests: {
    total: number
    errors: number
    errorRatePct: number
    dataLatency: LatencySummary
  }
  ai: {
    totalRuns: number
    liveLlmCalls: number
    cacheHits: number
    llmCallsSaved: number
    cacheHitRatePct: number
    citationsIssued: number
    adviceRefused: number
    safetyBlocks: {
      hallucinatedCitations: number
      hallucinatedAuthors: number
      hallucinatedSymbols: number
    }
    latency: {
      liveLlm: LatencySummary
      cached: LatencySummary
      deterministic: LatencySummary
    }
  }
  endpoints: EndpointMetric[]
}

const maxSamples = 200

export function percentile(values: readonly number[], p: number): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const rank = Math.ceil((p / 100) * sorted.length) - 1
  const idx = Math.max(0, Math.min(sorted.length - 1, rank))
  return Math.round(sorted[idx] * 10) / 10
}

function summarize(samples: number[], totalCount: number): LatencySummary {
  return {
    count: totalCount,
    p50Ms: percentile(samples, 50),
    p95Ms: percentile(samples, 95),
  }
}

function pushSample(buf: number[], ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return
  if (buf.length >= maxSamples) buf.shift()
  buf.push(ms)
}

export function createMetrics(clock = Date.now) {
  const startedAt = clock()
  let requestsTotal = 0
  let errorsTotal = 0
  let dataCount = 0
  const dataSamples: number[] = []

  let aiTotalRuns = 0
  let aiLiveCalls = 0
  let aiCacheHits = 0
  let aiLlmCallsSaved = 0
  let aiDeterministicCount = 0
  let citationsIssued = 0
  let adviceRefused = 0
  let hallucinatedCitations = 0
  let hallucinatedAuthors = 0
  let hallucinatedSymbols = 0

  const liveSamples: number[] = []
  const cachedSamples: number[] = []
  const deterministicSamples: number[] = []

  const endpoints = new Map<string, { count: number; errors: number; samples: number[] }>()

  function recordHttp(route: string, statusCode: number, durationMs: number) {
    if (!route || route === 'GET /v1/metrics') return
    requestsTotal += 1
    const failed = statusCode >= 400
    if (failed) errorsTotal += 1
    if (!route.includes('/v1/ai/') && !route.includes('/v1/claims/')) {
      dataCount += 1
      pushSample(dataSamples, durationMs)
    }
    let entry = endpoints.get(route)
    if (!entry) {
      entry = { count: 0, errors: 0, samples: [] }
      endpoints.set(route, entry)
    }
    entry.count += 1
    if (failed) entry.errors += 1
    pushSample(entry.samples, durationMs)
  }

  function recordAiRun(event: {
    engine: 'gemini' | 'openai' | 'deterministic'
    cached: boolean
    latencyMs: number
    citationsCount: number
    adviceRefused?: boolean
    savedLlmCall?: boolean
    blockedCitations?: number
    blockedAuthors?: number
    blockedSymbols?: number
  }) {
    aiTotalRuns += 1
    citationsIssued += Math.max(0, event.citationsCount)
    if (event.adviceRefused) adviceRefused += 1
    if (event.blockedCitations) hallucinatedCitations += event.blockedCitations
    if (event.blockedAuthors) hallucinatedAuthors += event.blockedAuthors
    if (event.blockedSymbols) hallucinatedSymbols += event.blockedSymbols

    if (event.cached) {
      aiCacheHits += 1
      aiLlmCallsSaved += 1
      pushSample(cachedSamples, event.latencyMs)
    } else if (event.engine === 'deterministic') {
      aiDeterministicCount += 1
      if (event.savedLlmCall || event.adviceRefused) aiLlmCallsSaved += 1
      pushSample(deterministicSamples, event.latencyMs)
    } else {
      aiLiveCalls += 1
      pushSample(liveSamples, event.latencyMs)
    }
  }

  function snapshot(): MetricsSnapshot {
    const coins = Object.keys(coinsCatalog).length
    const usStocks = issuers.length
    const canadianStocks = Object.keys(marketsCatalog.Canada).length
    const fxPairs = Object.keys(marketsCatalog.FX).length
    const trackedInstruments = coins + usStocks + canadianStocks + fxPairs

    const endpointList: EndpointMetric[] = [...endpoints.entries()]
      .map(([route, stats]) => ({
        route,
        count: stats.count,
        errors: stats.errors,
        p50Ms: percentile(stats.samples, 50),
        p95Ms: percentile(stats.samples, 95),
      }))
      .sort((a, b) => b.count - a.count || a.route.localeCompare(b.route))

    return {
      asOf: new Date(clock()).toISOString(),
      uptimeSeconds: Math.max(0, Math.floor((clock() - startedAt) / 1000)),
      coverage: {
        trackedInstruments,
        coins,
        usStocks,
        canadianStocks,
        fxPairs,
      },
      requests: {
        total: requestsTotal,
        errors: errorsTotal,
        errorRatePct: requestsTotal > 0 ? Math.round((errorsTotal / requestsTotal) * 1000) / 10 : 0,
        dataLatency: summarize(dataSamples, dataCount),
      },
      ai: {
        totalRuns: aiTotalRuns,
        liveLlmCalls: aiLiveCalls,
        cacheHits: aiCacheHits,
        llmCallsSaved: aiLlmCallsSaved,
        cacheHitRatePct: aiTotalRuns > 0 ? Math.round((aiCacheHits / aiTotalRuns) * 1000) / 10 : 0,
        citationsIssued,
        adviceRefused,
        safetyBlocks: {
          hallucinatedCitations,
          hallucinatedAuthors,
          hallucinatedSymbols,
        },
        latency: {
          liveLlm: summarize(liveSamples, aiLiveCalls),
          cached: summarize(cachedSamples, aiCacheHits),
          deterministic: summarize(deterministicSamples, aiDeterministicCount),
        },
      },
      endpoints: endpointList,
    }
  }

  return { recordHttp, recordAiRun, snapshot }
}

export type MetricsService = ReturnType<typeof createMetrics>
