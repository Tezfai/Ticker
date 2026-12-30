import * as WebBrowser from 'expo-web-browser'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import SlidersHorizontal from 'lucide-react-native/icons/sliders-horizontal'
import Sparkles from 'lucide-react-native/icons/sparkles'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { engineLabels } from './analyst'
import { apiOrigin } from './api'
import { formatShortDate } from './chart'
import { type Asset, changeText, priceText, type Quote } from './crypto'
import { usePreview } from './crypto-ui'
import { type Market, marketStale } from './market'
import { trackUsage } from './metrics-ui'
import { ChangeBadge } from './price-chart'
import {
  buildCoinCandidates,
  buildStockCandidates,
  defaultStockFilter,
  hasCustomStockFilters,
  loadScreener,
  parseScreenerSnapshot,
  runScreenerBrief,
  type ScreenerBriefResponse,
  type ScreenerCoinRow,
  type ScreenerPresetId,
  type ScreenerSnapshot,
  type ScreenerStockRow,
  type StockFilter,
  type StockSortKey,
  screenCoins,
  screenerPresets,
  screenStocks,
} from './screener'
import { Button, Link, Notice, s, useColors } from './ui'
import { formatCompactUsd, formatMultiple, formatPercent } from './valuation'

const sortOptions: { key: StockSortKey; label: string }[] = [
  { key: 'default', label: 'Default' },
  { key: 'revenueYoYPct', label: 'Rev YoY' },
  { key: 'grossMarginPct', label: 'Gross Mgn' },
  { key: 'fcfYieldPct', label: 'FCF Yield' },
  { key: 'pe', label: 'Lowest P/E' },
  { key: 'changePct', label: 'Session' },
]

/** Yearly figures and latest filing of every US stock. Asks again while the API still gathers them. */
export function useStockFigures(attempt: number, enabled = true) {
  const [beat, next] = useState(0)
  const result = usePreview('screener', parseScreenerSnapshot, attempt + beat, enabled)
  const { data } = result
  useEffect(() => {
    if (!enabled || !data?.warming) return
    const timer = setTimeout(() => next((n) => n + 1), 4500)
    return () => clearTimeout(timer)
  }, [enabled, data])
  return result
}

function MetricChip({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const c = useColors()
  return (
    <View
      style={{
        backgroundColor: c.bg,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 9,
        paddingHorizontal: 9,
        paddingVertical: 5,
        gap: 1,
      }}
    >
      <Text style={{ fontSize: 10.5, color: c.muted }}>{label}</Text>
      <Text
        style={{
          fontSize: 12.5,
          fontWeight: '700',
          color: tone ?? c.ink,
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  )
}

function StockCandidateCard({
  rank,
  row,
  now,
  onOpen,
}: {
  rank: number
  row: ScreenerStockRow
  now: number
  onOpen: () => void
}) {
  const c = useColors()
  const stale = !row.quoteAt || marketStale(row.quoteAt, now)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={`Opens ${row.symbol} research page`}
      onPress={onOpen}
      style={({ pressed }) => ({
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 16,
        padding: 14,
        gap: 10,
        opacity: pressed ? 0.72 : 1,
      })}
    >
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={[s.row, { gap: 7 }]}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.accent }}>#{rank}</Text>
            <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>{row.symbol}</Text>
            {row.marketCap ? (
              <Text style={{ fontSize: 12, color: c.muted, fontVariant: ['tabular-nums'] }}>
                {formatCompactUsd(row.marketCap)}
              </Text>
            ) : null}
          </View>
          <Text numberOfLines={1} style={[s.small, { color: c.muted }]}>
            {row.company}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 3 }}>
          <View style={[s.row, { gap: 4 }]}>
            <Text style={[s.label, { color: c.ink, fontSize: 16, fontVariant: ['tabular-nums'] }]}>
              {row.price !== null ? priceText(row.price) : '—'}
            </Text>
            <ChevronRight size={15} color={c.muted} />
          </View>
          <ChangeBadge change={row.changePct} stale={stale} size="sm" />
        </View>
      </View>

      <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
        {row.revenueYoYPct !== null ? (
          <MetricChip
            label="Rev YoY"
            value={formatPercent(row.revenueYoYPct, true)}
            tone={row.revenueYoYPct >= 10 ? c.gain : row.revenueYoYPct < 0 ? c.loss : c.ink}
          />
        ) : null}
        {row.grossMarginPct !== null ? (
          <MetricChip label="Gross Mgn" value={formatPercent(row.grossMarginPct)} />
        ) : null}
        {row.fcfYieldPct !== null ? (
          <MetricChip
            label="FCF Yield"
            value={formatPercent(row.fcfYieldPct)}
            tone={row.fcfYieldPct >= 3 ? c.gain : undefined}
          />
        ) : null}
        {row.pe !== null && row.pe > 0 ? (
          <MetricChip label="P/E" value={formatMultiple(row.pe)} />
        ) : null}
        {row.latestFilingForm && row.latestFilingAt ? (
          <MetricChip
            label={`Form ${row.latestFilingForm}`}
            value={formatShortDate(row.latestFilingAt)}
            tone={c.accent}
          />
        ) : null}
      </View>
    </Pressable>
  )
}

function CoinCandidateCard({
  rank,
  row,
  onOpen,
}: {
  rank: number
  row: ScreenerCoinRow
  onOpen: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={`Opens ${row.symbol} detail page`}
      onPress={onOpen}
      style={({ pressed }) => ({
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 16,
        padding: 14,
        gap: 10,
        opacity: pressed ? 0.72 : 1,
      })}
    >
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }]}>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={[s.row, { gap: 7 }]}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: c.accent }}>#{rank}</Text>
            <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>{row.symbol}</Text>
          </View>
          <Text numberOfLines={1} style={[s.small, { color: c.muted }]}>
            {row.name}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 3 }}>
          <View style={[s.row, { gap: 4 }]}>
            <Text style={[s.label, { color: c.ink, fontSize: 16, fontVariant: ['tabular-nums'] }]}>
              {priceText(row.price)}
            </Text>
            <ChevronRight size={15} color={c.muted} />
          </View>
          <ChangeBadge change={row.change24h} size="sm" />
        </View>
      </View>

      <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
        {row.change7d !== null ? (
          <MetricChip
            label="7d Trend"
            value={changeText(row.change7d)}
            tone={row.change7d >= 0.8 ? c.gain : row.change7d <= -0.8 ? c.loss : c.ink}
          />
        ) : null}
        {row.change24h !== null ? (
          <MetricChip
            label="24h Move"
            value={changeText(row.change24h)}
            tone={row.change24h >= 0.8 ? c.gain : row.change24h <= -0.8 ? c.loss : c.ink}
          />
        ) : null}
      </View>
    </Pressable>
  )
}

export function ScreenerPanel({
  prices,
  now,
  openCoin,
  openMarket,
}: {
  prices: Map<Asset, Quote>
  now: number
  openCoin: (id: Asset) => void
  openMarket: (section: Market, symbol: string) => void
}) {
  const c = useColors()
  const [preset, setPreset] = useState<ScreenerPresetId>('high_margin')
  const [cryptoMode, setCryptoMode] = useState<'momentum_7d' | 'movers_24h'>('momentum_7d')
  const [filter, setFilter] = useState<StockFilter>(defaultStockFilter)
  const [showFilters, setShowFilters] = useState(false)
  const [snapshot, setSnapshot] = useState<ScreenerSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [brief, setBrief] = useState<{
    loading: boolean
    data?: ScreenerBriefResponse
    error?: string
  }>({ loading: false })
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchSnapshot = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setLoadError('')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 16_000)
    try {
      const next = await loadScreener(apiOrigin(), controller.signal)
      setSnapshot(next)
      if (next.warming) {
        if (pollRef.current) clearTimeout(pollRef.current)
        pollRef.current = setTimeout(() => {
          void fetchSnapshot(true)
        }, 4500)
      }
    } catch {
      if (!silent) {
        setLoadError('Screener is unavailable right now. Check that the local API is running.')
      }
    } finally {
      clearTimeout(timer)
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchSnapshot(false)
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current)
    }
  }, [fetchSnapshot])

  const stockScreen = useMemo(() => {
    if (preset === 'crypto_radar' || !snapshot) return null
    return screenStocks(snapshot.stocks, preset, filter, now)
  }, [preset, snapshot, filter, now])

  const coinScreen = useMemo(() => {
    if (preset !== 'crypto_radar') return null
    return screenCoins(prices, now, cryptoMode)
  }, [preset, prices, now, cryptoMode])

  const activeTitle = stockScreen?.title ?? coinScreen?.title ?? 'Screener'
  const activeCriteria = stockScreen?.criteria ?? coinScreen?.criteria ?? ''
  const candidateCount = stockScreen ? stockScreen.rows.length : (coinScreen?.rows.length ?? 0)

  async function explainTopCandidates() {
    if (brief.loading) return
    const candidates = stockScreen
      ? buildStockCandidates(stockScreen.rows)
      : coinScreen
        ? buildCoinCandidates(coinScreen.rows)
        : []
    if (!candidates.length) return
    setBrief({ loading: true })
    try {
      const data = await runScreenerBrief(apiOrigin(), {
        screenTitle: activeTitle,
        criteria: activeCriteria,
        candidates,
      })
      trackUsage('screenerBriefs')
      setBrief({ loading: false, data })
    } catch {
      setBrief({ loading: false, error: 'AI candidate brief unavailable right now.' })
    }
  }

  function openSymbolFromBrief(sym: string) {
    if (preset === 'crypto_radar') {
      const match = coinScreen?.rows.find((r) => r.symbol.toUpperCase() === sym.toUpperCase())
      if (match) openCoin(match.id)
      return
    }
    openMarket('USD', sym.toUpperCase())
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text
            accessibilityRole="header"
            style={{ fontSize: 21, letterSpacing: -0.45, fontWeight: '600', color: c.ink }}
          >
            Market Radar & Screener
          </Text>
          {preset !== 'crypto_radar' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowFilters((v) => !v)}
              style={[
                s.row,
                {
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: hasCustomStockFilters(filter) ? c.accent : c.line,
                  backgroundColor: hasCustomStockFilters(filter) ? c.tint : c.panel,
                },
              ]}
            >
              <SlidersHorizontal
                size={14}
                color={hasCustomStockFilters(filter) ? c.accent : c.muted}
              />
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: '600',
                  color: hasCustomStockFilters(filter) ? c.accent : c.ink,
                }}
              >
                Filters
              </Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={[s.small, { color: c.muted }]}>
          Deterministic quantitative filters first; AI explains only the narrowed candidates.
        </Text>
      </View>

      <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
        {screenerPresets.map((item) => {
          const active = preset === item.id
          return (
            <Pressable
              key={item.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => {
                setPreset(item.id)
                setBrief({ loading: false })
              }}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 11,
                borderWidth: 1,
                borderColor: active ? c.accent : c.line,
                backgroundColor: active ? c.tint : c.panel,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '600',
                  color: active ? c.accent : c.muted,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          )
        })}
      </View>

      {preset === 'crypto_radar' ? (
        <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
          {(
            [
              ['momentum_7d', 'Top 7d trend'],
              ['movers_24h', 'Biggest 24h moves'],
            ] as const
          ).map(([key, label]) => {
            const active = cryptoMode === key
            return (
              <Pressable
                key={key}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => {
                  setCryptoMode(key)
                  setBrief({ loading: false })
                }}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: active ? c.accent : c.line,
                  backgroundColor: active ? c.panel : 'transparent',
                }}
              >
                <Text
                  style={{ fontSize: 12.5, fontWeight: '600', color: active ? c.ink : c.muted }}
                >
                  {label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}

      {preset !== 'crypto_radar' && showFilters ? (
        <View
          style={{
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 16,
            padding: 14,
            gap: 12,
          }}
        >
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[s.label, { color: c.ink }]}>Custom numeric filters</Text>
            {hasCustomStockFilters(filter) ? (
              <Link
                label="Reset"
                onPress={() => {
                  setFilter(defaultStockFilter)
                  setBrief({ loading: false })
                }}
              />
            ) : null}
          </View>
          <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
            {[
              {
                label: 'Positive FCF',
                active: filter.positiveFcfOnly,
                toggle: () => setFilter((f) => ({ ...f, positiveFcfOnly: !f.positiveFcfOnly })),
              },
              {
                label: 'P/E ≤ 25×',
                active: filter.maxPe === 25,
                toggle: () => setFilter((f) => ({ ...f, maxPe: f.maxPe === 25 ? null : 25 })),
              },
              {
                label: 'Gross Mgn ≥ 50%',
                active: filter.minGrossMarginPct === 50,
                toggle: () =>
                  setFilter((f) => ({
                    ...f,
                    minGrossMarginPct: f.minGrossMarginPct === 50 ? null : 50,
                  })),
              },
              {
                label: 'Rev YoY ≥ 10%',
                active: filter.minRevGrowthPct === 10,
                toggle: () =>
                  setFilter((f) => ({
                    ...f,
                    minRevGrowthPct: f.minRevGrowthPct === 10 ? null : 10,
                  })),
              },
              {
                label: 'Recent SEC filing',
                active: filter.hasRecentFiling,
                toggle: () => setFilter((f) => ({ ...f, hasRecentFiling: !f.hasRecentFiling })),
              },
            ].map((chip) => (
              <Pressable
                key={chip.label}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: chip.active }}
                onPress={() => {
                  chip.toggle()
                  setBrief({ loading: false })
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: chip.active ? c.accent : c.line,
                  backgroundColor: chip.active ? c.tint : c.bg,
                }}
              >
                <Text
                  style={{
                    fontSize: 12.5,
                    fontWeight: '600',
                    color: chip.active ? c.accent : c.muted,
                  }}
                >
                  {chip.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, color: c.muted }}>Sort order</Text>
            <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
              {sortOptions.map((opt) => {
                const active = filter.sortBy === opt.key
                return (
                  <Pressable
                    key={opt.key}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => {
                      setFilter((f) => ({ ...f, sortBy: opt.key }))
                      setBrief({ loading: false })
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 9,
                      borderWidth: 1,
                      borderColor: active ? c.accent : c.line,
                      backgroundColor: active ? c.bg : 'transparent',
                    }}
                  >
                    <Text
                      style={{ fontSize: 12, fontWeight: '600', color: active ? c.ink : c.muted }}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
        </View>
      ) : null}

      {preset !== 'crypto_radar' && snapshot ? (
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
          <Text style={[s.small, { color: c.muted }]}>
            {candidateCount} of {snapshot.coverage.total} US stocks · SEC fundamentals{' '}
            {snapshot.coverage.fundamentals}/{snapshot.coverage.total}
            {snapshot.warming ? ' (warming…)' : ''}
          </Text>
          <Link label="Refresh" onPress={() => void fetchSnapshot(false)} disabled={loading} />
        </View>
      ) : null}

      {loadError ? <Notice message={loadError} /> : null}

      {candidateCount > 0 ? (
        <Button
          label={`Explain top ${Math.min(5, candidateCount)} candidates (AI)`}
          icon={<Sparkles size={17} color={c.onButton} />}
          busy={brief.loading}
          onPress={() => void explainTopCandidates()}
        />
      ) : null}

      {brief.error ? <Notice message={brief.error} /> : null}

      {brief.data ? (
        <View
          style={{
            backgroundColor: c.panel,
            borderColor: c.accent,
            borderWidth: 1,
            borderRadius: 16,
            padding: 15,
            gap: 12,
          }}
        >
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
            <View style={[s.row, { gap: 6 }]}>
              <Sparkles size={16} color={c.accent} />
              <Text style={[s.label, { color: c.ink }]}>AI Market Radar Brief</Text>
            </View>
            <Text style={{ fontSize: 11.5, fontWeight: '600', color: c.accent }}>
              {engineLabels[brief.data.engine]} · {brief.data.latencyMs} ms
              {brief.data.cached ? ' · Cached' : ''}
            </Text>
          </View>

          <Text style={[s.body, { color: c.ink }]}>{brief.data.headline}</Text>

          {brief.data.leaders.length > 0 ? (
            <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: c.muted }}>
                CANDIDATE BREAKDOWN
              </Text>
              {brief.data.leaders.map((leader) => (
                <Pressable
                  key={`${leader.symbol}-${leader.citationId}`}
                  accessibilityRole="button"
                  onPress={() => openSymbolFromBrief(leader.symbol)}
                  style={{ gap: 3, paddingVertical: 3 }}
                >
                  <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: c.accent }}>
                      {leader.symbol}
                    </Text>
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: '600',
                        color: c.ink,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {leader.metricHighlight}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: c.muted }}>[{leader.citationId}]</Text>
                  </View>
                  <Text style={[s.small, { color: c.muted }]}>{leader.rationale}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {brief.data.tradeoffs.length > 0 ? (
            <View style={{ gap: 4, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: c.muted }}>
                KEY TRADE-OFFS
              </Text>
              {brief.data.tradeoffs.map((item) => (
                <Text key={item} style={[s.small, { color: c.ink }]}>
                  • {item}
                </Text>
              ))}
            </View>
          ) : null}

          {brief.data.watchNext.length > 0 ? (
            <View style={{ gap: 4, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: c.muted }}>WATCH NEXT</Text>
              {brief.data.watchNext.map((item) => (
                <Text key={item} style={[s.small, { color: c.muted }]}>
                  • {item}
                </Text>
              ))}
            </View>
          ) : null}

          {brief.data.citations.length > 0 ? (
            <View style={{ gap: 4, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
              {brief.data.citations.map((cite) => {
                const href = cite.url
                return href ? (
                  <Pressable
                    key={cite.id}
                    accessibilityRole="link"
                    onPress={() => {
                      trackUsage('citationsOpened')
                      void WebBrowser.openBrowserAsync(href).catch(() => {})
                    }}
                    style={[s.row, { gap: 5, alignItems: 'flex-start' }]}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: c.accent }}>
                      [{cite.id}]
                    </Text>
                    <Text style={{ fontSize: 12, color: c.muted, flex: 1 }}>{cite.label}</Text>
                    <ArrowUpRight size={13} color={c.accent} style={{ marginTop: 2 }} />
                  </Pressable>
                ) : (
                  <Text key={cite.id} style={{ fontSize: 12, color: c.muted }}>
                    [{cite.id}] {cite.label}
                  </Text>
                )
              })}
            </View>
          ) : null}

          <Text style={{ fontSize: 11.5, color: c.muted }}>{brief.data.disclaimer}</Text>
        </View>
      ) : null}

      {preset !== 'crypto_radar' ? (
        loading && !snapshot ? (
          <ActivityIndicator color={c.accent} />
        ) : stockScreen && stockScreen.rows.length > 0 ? (
          <View style={{ gap: 10 }}>
            {stockScreen.rows.map((row, idx) => (
              <StockCandidateCard
                key={row.symbol}
                rank={idx + 1}
                row={row}
                now={now}
                onOpen={() => openMarket('USD', row.symbol)}
              />
            ))}
          </View>
        ) : (
          <View
            style={{
              backgroundColor: c.panel,
              borderColor: c.line,
              borderWidth: 1,
              borderRadius: 16,
              padding: 16,
              gap: 6,
            }}
          >
            <Text style={[s.label, { color: c.ink }]}>
              {snapshot?.warming
                ? 'Warming SEC EDGAR fundamentals…'
                : 'No stocks matched this screen'}
            </Text>
            <Text style={[s.small, { color: c.muted }]}>
              {snapshot?.warming
                ? 'Audited SEC XBRL data is loading sequentially in the background and will appear automatically in a few seconds.'
                : 'Try relaxing custom numeric filters or switching to another radar preset.'}
            </Text>
          </View>
        )
      ) : coinScreen && coinScreen.rows.length > 0 ? (
        <View style={{ gap: 10 }}>
          {coinScreen.rows.slice(0, 20).map((row, idx) => (
            <CoinCandidateCard
              key={row.id}
              rank={idx + 1}
              row={row}
              onOpen={() => openCoin(row.id)}
            />
          ))}
        </View>
      ) : (
        <Text style={[s.body, { color: c.muted }]}>
          No fresh coin quotes available for Crypto Radar yet. Pull down to refresh.
        </Text>
      )}
    </View>
  )
}
