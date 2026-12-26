import * as SecureStore from 'expo-secure-store'
import Activity from 'lucide-react-native/icons/activity'
import Award from 'lucide-react-native/icons/award'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronUp from 'lucide-react-native/icons/chevron-up'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { useAlerts } from './alerts-ui'
import { apiOrigin } from './api'
import {
  type ApiMetricsSnapshot,
  bumpUsageCounter,
  computeResearchDimensions,
  decodeUsageCounters,
  emptyUsage,
  formatLatencyMs,
  loadApiMetrics,
  type UsageCounters,
  type UsageKey,
} from './metrics'
import { sessionStore } from './sessionStore'
import { useTheses } from './theses-ui'
import { Link, s, useColors } from './ui'

const store = sessionStore(SecureStore)
let activeUsageUserId: string | null = null
let writeQueue: Promise<unknown> = Promise.resolve()

export function setActiveUsageUser(userId: string | null) {
  activeUsageUserId = userId
}

export function trackUsage(key: UsageKey) {
  const uid = activeUsageUserId
  if (!uid) return
  const storageKey = `ticker.usage.${uid}`
  writeQueue = writeQueue
    .then(async () => {
      const current = decodeUsageCounters(await store.getItem(storageKey))
      const next = bumpUsageCounter(current, key)
      await store.setItem(storageKey, JSON.stringify(next))
    })
    .catch(() => {})
}

function MetricTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: string
  sub?: string
  tone?: string
}) {
  const c = useColors()
  return (
    <View
      style={{
        width: '48.4%',
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 13,
        padding: 11,
        gap: 3,
      }}
    >
      <Text numberOfLines={1} style={{ fontSize: 11.5, color: c.muted }}>
        {label}
      </Text>
      <Text
        style={{
          fontSize: 18,
          fontWeight: '700',
          color: tone ?? c.ink,
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
      {sub ? (
        <Text numberOfLines={1} style={{ fontSize: 11, color: c.muted }}>
          {sub}
        </Text>
      ) : null}
    </View>
  )
}

export function ResearchMetricsCard({
  userId,
  watchlistSize,
}: {
  userId: string
  watchlistSize: number
}) {
  const c = useColors()
  const theses = useTheses(userId)
  const alerts = useAlerts(userId)
  const [usage, setUsage] = useState<UsageCounters>(emptyUsage)
  const [apiMetrics, setApiMetrics] = useState<ApiMetricsSnapshot | null>(null)
  const [loadingApi, setLoadingApi] = useState(true)
  const [showEndpoints, setShowEndpoints] = useState(false)

  const refreshMetrics = useCallback(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    setLoadingApi(true)
    loadApiMetrics(apiOrigin(), controller.signal)
      .then((snap) => setApiMetrics(snap))
      .catch(() => setApiMetrics(null))
      .finally(() => {
        clearTimeout(timer)
        setLoadingApi(false)
      })
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [])

  useEffect(() => {
    let active = true
    store
      .getItem(`ticker.usage.${userId}`)
      .then((raw) => {
        if (active) setUsage(decodeUsageCounters(raw))
      })
      .catch(() => {})
    const cancel = refreshMetrics()
    return () => {
      active = false
      cancel()
    }
  }, [userId, refreshMetrics])

  const dims = computeResearchDimensions({
    theses: theses.items,
    rules: alerts.rules,
    deliveries: alerts.deliveries,
    usage,
    watchlistSize,
  })

  const totalBlocks = apiMetrics
    ? apiMetrics.ai.safetyBlocks.hallucinatedCitations +
      apiMetrics.ai.safetyBlocks.hallucinatedAuthors +
      apiMetrics.ai.safetyBlocks.hallucinatedSymbols
    : 0

  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 18, gap: 16 }}>
      {/* F-07 Multi-Dimensional Research Reputation */}
      <View style={{ gap: 10 }}>
        <View style={[s.row, { gap: 7 }]}>
          <Award size={18} color={c.accent} />
          <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>Research profile (F-07)</Text>
        </View>
        <Text style={[s.small, { color: c.muted }]}>
          Multi-dimensional research habits on this device — separate from raw profit scores.
        </Text>
        <View
          style={{
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 15,
            padding: 13,
            gap: 10,
          }}
        >
          <View style={{ gap: 2 }}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>Evidence rigor</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: c.accent }}>
                {dims.evidenceRigor.level}
              </Text>
            </View>
            <Text style={[s.small, { color: c.ink }]}>{dims.evidenceRigor.detail}</Text>
          </View>
          <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 9, gap: 2 }}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>Forecast calibration</Text>
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '700',
                  color:
                    dims.calibration.hitRatePct !== null
                      ? dims.calibration.hitRatePct >= 50
                        ? c.gain
                        : c.loss
                      : c.muted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {dims.calibration.hitRatePct !== null
                  ? `${dims.calibration.hitRatePct.toFixed(0)}%`
                  : `${dims.calibration.activeCount} open`}
              </Text>
            </View>
            <Text style={[s.small, { color: c.ink }]}>{dims.calibration.detail}</Text>
          </View>
          <View style={{ borderTopWidth: 1, borderColor: c.line, paddingTop: 9, gap: 2 }}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>Watchlist discipline</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: c.ink }}>
                {dims.monitoring.activeAlerts} watching
              </Text>
            </View>
            <Text style={[s.small, { color: c.ink }]}>{dims.monitoring.detail}</Text>
          </View>
        </View>
      </View>

      {/* Personal Usefulness Counters */}
      <View style={{ gap: 8 }}>
        <Text style={[s.label, { color: c.ink, fontSize: 15 }]}>Device research usage</Text>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            rowGap: 8,
          }}
        >
          <MetricTile label="AI research queries" value={String(usage.researchQueries)} />
          <MetricTile
            label="Claims & theses checked"
            value={String(usage.factChecks + usage.thesisChecks)}
            sub={`${usage.factChecks} claims · ${usage.thesisChecks} theses`}
          />
          <MetricTile
            label="Briefs generated"
            value={String(usage.communityBriefs + usage.screenerBriefs)}
            sub={`${usage.communityBriefs} threads · ${usage.screenerBriefs} radar`}
          />
          <MetricTile
            label="Primary sources opened"
            value={String(usage.citationsOpened)}
            sub="SEC & publisher links"
          />
        </View>
      </View>

      {/* Live API Performance & Grounding Telemetry */}
      <View style={{ gap: 10 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View style={[s.row, { gap: 7 }]}>
            <Activity size={17} color={c.accent} />
            <Text style={[s.label, { color: c.ink, fontSize: 15 }]}>
              Live performance & AI safety
            </Text>
          </View>
          <Link label="Refresh" disabled={loadingApi} onPress={refreshMetrics} />
        </View>

        {loadingApi && !apiMetrics ? (
          <ActivityIndicator color={c.accent} />
        ) : apiMetrics ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                rowGap: 8,
              }}
            >
              <MetricTile
                label="Tracked universe"
                value={`${apiMetrics.coverage.trackedInstruments} assets`}
                sub={`${apiMetrics.coverage.coins} coins · ${apiMetrics.coverage.usStocks} US · ${apiMetrics.coverage.canadianStocks} CAD · ${apiMetrics.coverage.fxPairs} FX`}
              />
              <MetricTile
                label="Data API p50 / p95"
                value={formatLatencyMs(apiMetrics.requests.dataLatency.p50Ms)}
                sub={`p95 ${formatLatencyMs(apiMetrics.requests.dataLatency.p95Ms)} · ${apiMetrics.requests.total} reqs`}
              />
              <MetricTile
                label="AI cached p50"
                value={formatLatencyMs(apiMetrics.ai.latency.cached.p50Ms)}
                sub={`${apiMetrics.ai.cacheHitRatePct}% hit · ${apiMetrics.ai.llmCallsSaved} calls saved`}
                tone={c.gain}
              />
              <MetricTile
                label="AI live LLM p50"
                value={formatLatencyMs(apiMetrics.ai.latency.liveLlm.p50Ms)}
                sub={`${apiMetrics.ai.liveLlmCalls} live · ${apiMetrics.ai.citationsIssued} cites`}
              />
            </View>

            <View
              style={{
                backgroundColor: c.panel,
                borderColor: c.line,
                borderWidth: 1,
                borderRadius: 13,
                padding: 12,
                gap: 4,
              }}
            >
              <Text style={[s.small, { color: c.ink, fontWeight: '600' }]}>
                AI grounding guardrails active
              </Text>
              <Text style={[s.small, { color: c.muted }]}>
                {apiMetrics.ai.adviceRefused} advice prompts refused · {totalBlocks} hallucinated
                citations/handles/tickers blocked · {apiMetrics.requests.errorRatePct}% API error
                rate
              </Text>
            </View>

            {apiMetrics.endpoints.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowEndpoints((v) => !v)}
                  style={[s.row, { justifyContent: 'space-between', minHeight: 36 }]}
                >
                  <Text style={[s.small, { color: c.accent, fontWeight: '600' }]}>
                    {showEndpoints
                      ? 'Hide endpoint latencies'
                      : `View endpoint latencies (${apiMetrics.endpoints.length})`}
                  </Text>
                  {showEndpoints ? (
                    <ChevronUp size={15} color={c.accent} />
                  ) : (
                    <ChevronDown size={15} color={c.accent} />
                  )}
                </Pressable>
                {showEndpoints ? (
                  <View
                    style={{
                      backgroundColor: c.panel,
                      borderColor: c.line,
                      borderWidth: 1,
                      borderRadius: 13,
                      padding: 11,
                      gap: 8,
                    }}
                  >
                    {apiMetrics.endpoints.slice(0, 10).map((ep) => (
                      <View
                        key={ep.route}
                        style={[s.row, { justifyContent: 'space-between', gap: 8 }]}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 12, color: c.ink, flex: 1, fontWeight: '500' }}
                        >
                          {ep.route}
                        </Text>
                        <Text
                          style={{
                            fontSize: 11.5,
                            color: c.muted,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {ep.count}× · p50 {formatLatencyMs(ep.p50Ms)} · p95{' '}
                          {formatLatencyMs(ep.p95Ms)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        ) : (
          <Text style={[s.small, { color: c.muted }]}>
            Live API telemetry is unavailable until the local Ticker API is reachable.
          </Text>
        )}
      </View>
    </View>
  )
}
