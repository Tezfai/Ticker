import type { AlertDelivery, AlertRule } from './alerts'
import { type Thesis, thesisStats } from './theses'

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

export type ApiMetricsSnapshot = {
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

export type UsageCounters = {
  researchQueries: number
  factChecks: number
  communityBriefs: number
  thesisChecks: number
  screenerBriefs: number
  citationsOpened: number
}

export type UsageKey = keyof UsageCounters

export const emptyUsage: UsageCounters = {
  researchQueries: 0,
  factChecks: 0,
  communityBriefs: 0,
  thesisChecks: 0,
  screenerBriefs: 0,
  citationsOpened: 0,
}

export type ResearchDimensions = {
  evidenceRigor: {
    level: 'Starting' | 'Developing' | 'Disciplined' | 'High rigor'
    totalActions: number
    detail: string
  }
  calibration: {
    hitRatePct: number | null
    resolvedCount: number
    activeCount: number
    totalCount: number
    detail: string
  }
  monitoring: {
    activeAlerts: number
    triggeredAlerts: number
    watchlistSize: number
    detail: string
  }
}

const nonNegInt = (v: unknown): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0
const optMs = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null

function parseLatency(raw: unknown): LatencySummary {
  const s = raw as LatencySummary | undefined
  return {
    count: nonNegInt(s?.count),
    p50Ms: optMs(s?.p50Ms),
    p95Ms: optMs(s?.p95Ms),
  }
}

export function parseApiMetrics(raw: unknown): ApiMetricsSnapshot {
  const m = raw as ApiMetricsSnapshot
  if (!m || typeof m.asOf !== 'string' || !m.coverage || !m.requests || !m.ai) {
    throw new Error('Invalid metrics payload')
  }
  const endpoints: EndpointMetric[] = Array.isArray(m.endpoints)
    ? m.endpoints.flatMap((item) => {
        const e = item as EndpointMetric
        if (!e || typeof e.route !== 'string') return []
        return [
          {
            route: e.route,
            count: nonNegInt(e.count),
            errors: nonNegInt(e.errors),
            p50Ms: optMs(e.p50Ms),
            p95Ms: optMs(e.p95Ms),
          },
        ]
      })
    : []
  return {
    asOf: m.asOf,
    uptimeSeconds: nonNegInt(m.uptimeSeconds),
    coverage: {
      trackedInstruments: nonNegInt(m.coverage.trackedInstruments),
      coins: nonNegInt(m.coverage.coins),
      usStocks: nonNegInt(m.coverage.usStocks),
      canadianStocks: nonNegInt(m.coverage.canadianStocks),
      fxPairs: nonNegInt(m.coverage.fxPairs),
    },
    requests: {
      total: nonNegInt(m.requests.total),
      errors: nonNegInt(m.requests.errors),
      errorRatePct:
        typeof m.requests.errorRatePct === 'number' && Number.isFinite(m.requests.errorRatePct)
          ? m.requests.errorRatePct
          : 0,
      dataLatency: parseLatency(m.requests.dataLatency),
    },
    ai: {
      totalRuns: nonNegInt(m.ai.totalRuns),
      liveLlmCalls: nonNegInt(m.ai.liveLlmCalls),
      cacheHits: nonNegInt(m.ai.cacheHits),
      llmCallsSaved: nonNegInt(m.ai.llmCallsSaved),
      cacheHitRatePct:
        typeof m.ai.cacheHitRatePct === 'number' && Number.isFinite(m.ai.cacheHitRatePct)
          ? m.ai.cacheHitRatePct
          : 0,
      citationsIssued: nonNegInt(m.ai.citationsIssued),
      adviceRefused: nonNegInt(m.ai.adviceRefused),
      safetyBlocks: {
        hallucinatedCitations: nonNegInt(m.ai.safetyBlocks?.hallucinatedCitations),
        hallucinatedAuthors: nonNegInt(m.ai.safetyBlocks?.hallucinatedAuthors),
        hallucinatedSymbols: nonNegInt(m.ai.safetyBlocks?.hallucinatedSymbols),
      },
      latency: {
        liveLlm: parseLatency(m.ai.latency?.liveLlm),
        cached: parseLatency(m.ai.latency?.cached),
        deterministic: parseLatency(m.ai.latency?.deterministic),
      },
    },
    endpoints,
  }
}

export function decodeUsageCounters(raw: string | null): UsageCounters {
  if (!raw) return { ...emptyUsage }
  try {
    const parsed = JSON.parse(raw) as Partial<UsageCounters>
    if (!parsed || typeof parsed !== 'object') return { ...emptyUsage }
    return {
      researchQueries: nonNegInt(parsed.researchQueries),
      factChecks: nonNegInt(parsed.factChecks),
      communityBriefs: nonNegInt(parsed.communityBriefs),
      thesisChecks: nonNegInt(parsed.thesisChecks),
      screenerBriefs: nonNegInt(parsed.screenerBriefs),
      citationsOpened: nonNegInt(parsed.citationsOpened),
    }
  } catch {
    return { ...emptyUsage }
  }
}

export function bumpUsageCounter(current: UsageCounters, key: UsageKey): UsageCounters {
  return { ...current, [key]: current[key] + 1 }
}

export function formatLatencyMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—'
  if (ms < 1) return '<1 ms'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export function computeResearchDimensions(input: {
  theses: Thesis[]
  rules: AlertRule[]
  deliveries: AlertDelivery[]
  usage: UsageCounters
  watchlistSize: number
}): ResearchDimensions {
  const stats = thesisStats(input.theses)
  const totalActions =
    input.usage.researchQueries +
    input.usage.factChecks +
    input.usage.communityBriefs +
    input.usage.thesisChecks +
    input.usage.screenerBriefs +
    input.usage.citationsOpened

  const level: ResearchDimensions['evidenceRigor']['level'] =
    totalActions >= 25
      ? 'High rigor'
      : totalActions >= 10
        ? 'Disciplined'
        : totalActions >= 3
          ? 'Developing'
          : 'Starting'

  const activeAlerts = input.rules.filter((r) => r.enabled).length
  const triggeredAlerts = input.deliveries.length

  return {
    evidenceRigor: {
      level,
      totalActions,
      detail: `${input.usage.factChecks + input.usage.thesisChecks} checks · ${input.usage.citationsOpened} primary sources opened`,
    },
    calibration: {
      hitRatePct: stats.hitRatePct,
      resolvedCount: stats.resolved,
      activeCount: stats.active,
      totalCount: stats.total,
      detail:
        stats.resolved > 0 && stats.hitRatePct !== null
          ? `${stats.hitRatePct.toFixed(0)}% hit rate across ${stats.resolved} resolved (${stats.active} active)`
          : stats.total > 0
            ? `${stats.active} active forecast${stats.active === 1 ? '' : 's'} awaiting horizon`
            : 'No structured theses recorded yet',
    },
    monitoring: {
      activeAlerts,
      triggeredAlerts,
      watchlistSize: input.watchlistSize,
      detail: `${input.watchlistSize} pinned · ${activeAlerts} active alert${activeAlerts === 1 ? '' : 's'} · ${triggeredAlerts} triggered`,
    },
  }
}

export async function loadApiMetrics(
  origin: string | undefined,
  signal?: AbortSignal,
): Promise<ApiMetricsSnapshot> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/metrics`, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(`Metrics responded ${response.status}`)
  return parseApiMetrics(await response.json())
}
