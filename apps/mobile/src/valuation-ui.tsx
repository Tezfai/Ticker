import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronUp from 'lucide-react-native/icons/chevron-up'
import Minus from 'lucide-react-native/icons/minus'
import Plus from 'lucide-react-native/icons/plus'
import RotateCcw from 'lucide-react-native/icons/rotate-ccw'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, Text, useWindowDimensions, View } from 'react-native'
import Svg, { Line, Rect } from 'react-native-svg'
import { changeColor } from './colors'
import { priceText } from './crypto'
import { ChangeBadge } from './price-chart'
import { Link, s, useColors } from './ui'
import {
  type AnnualStatement,
  buildPresetParams,
  computeMetrics,
  extractDcfAnchor,
  fiscalYearLabel,
  formatCompactUsd,
  formatMultiple,
  formatPercent,
  missingFigures,
  noValueReason,
  runDcfScenario,
  type ScenarioPreset,
  statementFcf,
} from './valuation'

type SeriesKind = 'revenue' | 'netIncome' | 'fcf'

const seriesLabels: Record<SeriesKind, string> = {
  revenue: 'Revenue',
  netIncome: 'Net income',
  fcf: 'Free cash flow',
}

function getSeriesValue(statement: AnnualStatement, kind: SeriesKind): number | null {
  if (kind === 'fcf') return statementFcf(statement)
  const v = statement.metrics[kind]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function Stepper({
  label,
  valueText,
  onDecrement,
  onIncrement,
  canDecrement,
  canIncrement,
}: {
  label: string
  valueText: string
  onDecrement: () => void
  onIncrement: () => void
  canDecrement: boolean
  canIncrement: boolean
}) {
  const c = useColors()
  return (
    <View
      style={[
        s.row,
        {
          justifyContent: 'space-between',
          paddingTop: 10,
          borderTopWidth: 1,
          borderColor: c.line,
        },
      ]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.small, { color: c.muted }]}>{label}</Text>
        <Text style={[s.label, { color: c.ink, fontVariant: ['tabular-nums'] }]}>{valueText}</Text>
      </View>
      <View style={[s.row, { gap: 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          disabled={!canDecrement}
          onPress={onDecrement}
          style={({ pressed }) => ({
            width: 40,
            height: 40,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.bg,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: !canDecrement ? 0.35 : pressed ? 0.65 : 1,
          })}
        >
          <Minus size={16} color={c.ink} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          disabled={!canIncrement}
          onPress={onIncrement}
          style={({ pressed }) => ({
            width: 40,
            height: 40,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: c.line,
            backgroundColor: c.bg,
            alignItems: 'center',
            justifyContent: 'center',
            opacity: !canIncrement ? 0.35 : pressed ? 0.65 : 1,
          })}
        >
          <Plus size={16} color={c.ink} />
        </Pressable>
      </View>
    </View>
  )
}

function MultiYearBarChart({
  history,
  kind,
  selectedIdx,
  onSelect,
}: {
  history: AnnualStatement[]
  kind: SeriesKind
  selectedIdx: number
  onSelect: (index: number) => void
}) {
  const c = useColors()
  const [width, setWidth] = useState(280)
  const values = history.map((h) => getSeriesValue(h, kind))
  const finiteValues = values.filter((v): v is number => v !== null)
  if (!finiteValues.length) return null

  const maxVal = Math.max(0, ...finiteValues)
  const minVal = Math.min(0, ...finiteValues)
  const span = maxVal - minVal || 1
  const chartHeight = 128
  const padTop = 8
  const padBottom = 8
  const plotH = chartHeight - padTop - padBottom
  const zeroY = padTop + (maxVal / span) * plotH
  const count = history.length
  const slotW = width / Math.max(1, count)
  const barW = Math.max(18, Math.min(44, slotW * 0.56))

  return (
    <View style={{ gap: 8 }}>
      <View
        style={{ flexDirection: 'row', justifyContent: 'space-around' }}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width)
          if (w > 0 && Math.abs(w - width) >= 2) setWidth(w)
        }}
      >
        {history.map((stmt, idx) => {
          const val = values[idx]
          const active = idx === selectedIdx
          return (
            <Pressable
              key={stmt.end}
              onPress={() => onSelect(idx)}
              style={{ flex: 1, alignItems: 'center' }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 11,
                  fontWeight: active ? '700' : '500',
                  color: active ? c.ink : c.muted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {val !== null ? formatCompactUsd(val) : '—'}
              </Text>
            </Pressable>
          )
        })}
      </View>

      <View style={{ width: '100%', height: chartHeight }}>
        <Svg width={width} height={chartHeight} viewBox={`0 0 ${width} ${chartHeight}`}>
          <Line
            x1={0}
            y1={zeroY}
            x2={width}
            y2={zeroY}
            stroke={c.line}
            strokeWidth={1}
            strokeDasharray={minVal < 0 ? '3 4' : undefined}
          />
          {history.map((stmt, idx) => {
            const val = values[idx]
            if (val === null) return null
            const cx = slotW * (idx + 0.5)
            const h = Math.max(4, (Math.abs(val) / span) * plotH)
            const y = val >= 0 ? zeroY - h : zeroY
            const color = val >= 0 ? c.gain : c.loss
            const active = idx === selectedIdx
            return (
              <Rect
                key={stmt.end}
                x={cx - barW / 2}
                y={y}
                width={barW}
                height={h}
                rx={6}
                fill={color}
                fillOpacity={active ? 1 : 0.48}
              />
            )
          })}
        </Svg>
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
        {history.map((stmt, idx) => {
          const active = idx === selectedIdx
          return (
            <Pressable
              key={stmt.end}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(idx)}
              style={{
                flex: 1,
                minHeight: 34,
                alignItems: 'center',
                justifyContent: 'center',
                borderBottomWidth: 2,
                borderColor: active ? c.accent : 'transparent',
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: active ? '700' : '500',
                  color: active ? c.ink : c.muted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                FY{fiscalYearLabel(stmt.end).slice(-2)}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

function ValuationLab({
  statement,
  historicalCagrPct,
  currentPrice,
  onOpenFiling,
}: {
  statement: AnnualStatement
  historicalCagrPct: number | null
  currentPrice: number | null
  onOpenFiling: (url: string) => void
}) {
  const c = useColors()
  const anchor = useMemo(() => extractDcfAnchor(statement), [statement])
  const [expanded, setExpanded] = useState(false)
  const [preset, setPreset] = useState<ScenarioPreset | 'custom'>('base')
  const baseDefaults = useMemo(
    () => buildPresetParams('base', historicalCagrPct),
    [historicalCagrPct],
  )
  const [growthRatePct, setGrowthRatePct] = useState(baseDefaults.growthRatePct)
  const [discountRatePct, setDiscountRatePct] = useState(baseDefaults.discountRatePct)
  const [terminalMultiple, setTerminalMultiple] = useState(baseDefaults.terminalMultiple)

  useEffect(() => {
    setPreset('base')
    setGrowthRatePct(baseDefaults.growthRatePct)
    setDiscountRatePct(baseDefaults.discountRatePct)
    setTerminalMultiple(baseDefaults.terminalMultiple)
  }, [baseDefaults])

  if (!anchor) {
    const reason = noValueReason(statement)
    return reason ? (
      <View
        style={{
          backgroundColor: c.panel,
          borderColor: c.line,
          borderWidth: 1,
          borderRadius: 18,
          padding: 16,
          gap: 8,
        }}
      >
        <Text style={[s.label, { color: c.ink, fontSize: 18 }]}>Valuation lab</Text>
        <Text style={[s.body, { color: c.ink }]}>No value for this company</Text>
        <Text style={[s.small, { color: c.muted }]}>{reason}</Text>
      </View>
    ) : null
  }

  const activeResult = runDcfScenario(
    { ...anchor, growthRatePct, discountRatePct, terminalMultiple },
    currentPrice,
  )
  const bearResult = runDcfScenario(
    { ...anchor, ...buildPresetParams('bear', historicalCagrPct) },
    currentPrice,
  )
  const baseResult = runDcfScenario(
    { ...anchor, ...buildPresetParams('base', historicalCagrPct) },
    currentPrice,
  )
  const bullResult = runDcfScenario(
    { ...anchor, ...buildPresetParams('bull', historicalCagrPct) },
    currentPrice,
  )

  if (!activeResult || !bearResult || !baseResult || !bullResult) return null

  function selectPreset(next: ScenarioPreset) {
    const p = buildPresetParams(next, historicalCagrPct)
    setPreset(next)
    setGrowthRatePct(p.growthRatePct)
    setDiscountRatePct(p.discountRatePct)
    setTerminalMultiple(p.terminalMultiple)
  }

  const rangeMin = Math.min(
    bearResult.impliedPerShare,
    activeResult.impliedPerShare,
    currentPrice ?? bearResult.impliedPerShare,
  )
  const rangeMax = Math.max(
    bullResult.impliedPerShare,
    activeResult.impliedPerShare,
    currentPrice ?? bullResult.impliedPerShare,
  )
  const rangeSpan = Math.max(1, rangeMax - rangeMin)
  const pctPos = (v: number) =>
    `${Math.max(2, Math.min(98, ((v - rangeMin) / rangeSpan) * 100))}%` as const

  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 18,
        padding: 16,
        gap: 14,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((v) => !v)}
        style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}
      >
        <View style={{ gap: 4, flex: 1 }}>
          <View style={[s.row, { gap: 8, flexWrap: 'wrap' }]}>
            <Text style={[s.label, { color: c.ink, fontSize: 18 }]}>Valuation lab</Text>
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.bg,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: '600', color: c.accent }}>
                Scenario model · Forecast
              </Text>
            </View>
          </View>
          <Text style={[s.small, { color: c.muted }]}>
            5-year DCF from audited SEC free cash flow
          </Text>
        </View>
        {expanded ? (
          <ChevronUp size={18} color={c.muted} />
        ) : (
          <ChevronDown size={18} color={c.muted} />
        )}
      </Pressable>

      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }]}>
        <View style={{ gap: 2 }}>
          <Text style={[s.small, { color: c.muted }]}>
            {preset === 'custom'
              ? 'Custom scenario'
              : `${preset[0].toUpperCase()}${preset.slice(1)} case`}{' '}
            implied value
          </Text>
          <Text
            style={[
              s.title,
              { color: c.ink, fontSize: 28, lineHeight: 34, fontVariant: ['tabular-nums'] },
            ]}
          >
            {priceText(activeResult.impliedPerShare)}
          </Text>
        </View>
        {activeResult.diffVsPricePct !== null ? (
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            <ChangeBadge change={activeResult.diffVsPricePct} size="md" />
            <Text style={[s.small, { color: c.muted }]}>vs. current price</Text>
          </View>
        ) : null}
      </View>

      <View style={{ gap: 6 }}>
        <View
          style={{
            height: 8,
            borderRadius: 4,
            backgroundColor: c.bg,
            borderWidth: 1,
            borderColor: c.line,
            position: 'relative',
            justifyContent: 'center',
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: pctPos(bearResult.impliedPerShare),
              width: 8,
              height: 8,
              borderRadius: 4,
              marginLeft: -4,
              backgroundColor: c.loss,
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: pctPos(baseResult.impliedPerShare),
              width: 8,
              height: 8,
              borderRadius: 4,
              marginLeft: -4,
              backgroundColor: c.accent,
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: pctPos(bullResult.impliedPerShare),
              width: 8,
              height: 8,
              borderRadius: 4,
              marginLeft: -4,
              backgroundColor: c.gain,
            }}
          />
          {currentPrice ? (
            <View
              style={{
                position: 'absolute',
                left: pctPos(currentPrice),
                width: 3,
                height: 16,
                borderRadius: 1.5,
                marginLeft: -1.5,
                backgroundColor: c.ink,
              }}
            />
          ) : null}
        </View>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text style={{ fontSize: 11.5, color: c.loss, fontVariant: ['tabular-nums'] }}>
            Bear {priceText(bearResult.impliedPerShare)}
          </Text>
          <Text style={{ fontSize: 11.5, color: c.accent, fontVariant: ['tabular-nums'] }}>
            Base {priceText(baseResult.impliedPerShare)}
          </Text>
          <Text style={{ fontSize: 11.5, color: c.gain, fontVariant: ['tabular-nums'] }}>
            Bull {priceText(bullResult.impliedPerShare)}
          </Text>
        </View>
      </View>

      <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
        {(['bear', 'base', 'bull'] as const).map((key) => {
          const active = preset === key
          const tone = !active
            ? c.muted
            : key === 'bear'
              ? c.loss
              : key === 'bull'
                ? c.gain
                : c.accent
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => selectPreset(key)}
              style={{
                flex: 1,
                minHeight: 38,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: active ? c.accent : c.line,
                backgroundColor: active ? c.bg : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '600', color: tone }}>
                {key[0].toUpperCase()}
                {key.slice(1)}
              </Text>
            </Pressable>
          )
        })}
        {preset === 'custom' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset to base case"
            onPress={() => selectPreset('base')}
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: c.line,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <RotateCcw size={15} color={c.muted} />
          </Pressable>
        ) : null}
      </View>

      {expanded ? (
        <View style={{ gap: 10 }}>
          <Stepper
            label="5-year annual cash flow growth"
            valueText={formatPercent(growthRatePct, true)}
            canDecrement={growthRatePct > -10}
            canIncrement={growthRatePct < 35}
            onDecrement={() => {
              setPreset('custom')
              setGrowthRatePct((v) => Math.max(-10, v - 1))
            }}
            onIncrement={() => {
              setPreset('custom')
              setGrowthRatePct((v) => Math.min(35, v + 1))
            }}
          />
          <Stepper
            label="Discount rate (WACC)"
            valueText={`${discountRatePct.toFixed(1)}%`}
            canDecrement={discountRatePct > 6}
            canIncrement={discountRatePct < 18}
            onDecrement={() => {
              setPreset('custom')
              setDiscountRatePct((v) => Math.max(6, Number((v - 0.5).toFixed(1))))
            }}
            onIncrement={() => {
              setPreset('custom')
              setDiscountRatePct((v) => Math.min(18, Number((v + 0.5).toFixed(1))))
            }}
          />
          <Stepper
            label="Year-5 terminal multiple"
            valueText={`${terminalMultiple}×`}
            canDecrement={terminalMultiple > 8}
            canIncrement={terminalMultiple < 35}
            onDecrement={() => {
              setPreset('custom')
              setTerminalMultiple((v) => Math.max(8, v - 1))
            }}
            onIncrement={() => {
              setPreset('custom')
              setTerminalMultiple((v) => Math.min(35, v + 1))
            }}
          />

          <View
            style={{
              gap: 6,
              paddingTop: 10,
              borderTopWidth: 1,
              borderColor: c.line,
            }}
          >
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>Base free cash flow</Text>
              <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                {formatCompactUsd(anchor.baseCashFlow)}
              </Text>
            </View>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>PV of 5-yr cash flows</Text>
              <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                {formatCompactUsd(activeResult.pvCashFlows)}
              </Text>
            </View>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>PV of terminal value</Text>
              <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                {formatCompactUsd(activeResult.pvTerminalValue)}
              </Text>
            </View>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>Audited cash added</Text>
              <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                {formatCompactUsd(anchor.cash)}
              </Text>
            </View>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.small, { color: c.muted }]}>Diluted shares (SEC)</Text>
              <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                {anchor.dilutedShares / 1e9 >= 1
                  ? `${(anchor.dilutedShares / 1e9).toFixed(2)}B`
                  : `${(anchor.dilutedShares / 1e6).toFixed(1)}M`}
              </Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="link"
            onPress={() => onOpenFiling(statement.url)}
            style={[s.row, { gap: 5, minHeight: 36 }]}
          >
            <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.accent }}>
              Anchored to SEC {statement.form} ({statement.end})
            </Text>
            <ArrowUpRight size={14} color={c.accent} />
          </Pressable>
          <Text style={[s.small, { color: c.muted }]}>
            Deterministic illustrative model built from audited SEC filings and user assumptions.
            Not a price target or personalized advice.
          </Text>
        </View>
      ) : (
        <View style={{ alignSelf: 'flex-start' }}>
          <Link label="Adjust assumptions & breakdown" onPress={() => setExpanded(true)} />
        </View>
      )}
    </View>
  )
}

export function FinancialsLab({
  annual,
  currentPrice,
  onOpenFiling,
}: {
  annual: {
    form: string
    end: string
    filed: string
    url: string
    rows: { label: string; value: number }[]
    history?: AnnualStatement[]
  }
  currentPrice: number | null
  onOpenFiling: (url: string) => void
}) {
  const c = useColors()
  const { width, fontScale } = useWindowDimensions()
  const twoCol = width >= 330 && fontScale <= 1.15
  const history = annual.history ?? []

  const availableSeries = useMemo(
    () =>
      (['revenue', 'netIncome', 'fcf'] as const).filter((k) =>
        history.some((h) => getSeriesValue(h, k) !== null),
      ),
    [history],
  )
  const [series, setSeries] = useState<SeriesKind>(availableSeries[0] ?? 'revenue')
  const [selectedIdx, setSelectedIdx] = useState(Math.max(0, history.length - 1))

  useEffect(() => {
    if (availableSeries.length && !availableSeries.includes(series)) setSeries(availableSeries[0])
    setSelectedIdx(Math.max(0, history.length - 1))
  }, [availableSeries, history.length, series])

  const metrics = useMemo(() => computeMetrics(history, currentPrice), [history, currentPrice])
  const selectedStmt = history[selectedIdx] ?? history[history.length - 1]
  const latestStmt = history[history.length - 1]

  const ratioTiles = useMemo(() => {
    if (!metrics) return []
    const items: { label: string; value: string; tone?: number | null }[] = []
    if (metrics.marketCap !== null)
      items.push({ label: 'Market cap (implied)', value: formatCompactUsd(metrics.marketCap) })
    if (metrics.pe !== null)
      items.push({ label: 'Trailing P/E', value: formatMultiple(metrics.pe) })
    if (metrics.ps !== null)
      items.push({ label: 'Price / Sales', value: formatMultiple(metrics.ps) })
    if (metrics.pfcf !== null)
      items.push({ label: 'Price / FCF', value: formatMultiple(metrics.pfcf) })
    if (metrics.fcfYieldPct !== null)
      items.push({ label: 'FCF yield', value: formatPercent(metrics.fcfYieldPct) })
    if (metrics.grossMarginPct !== null)
      items.push({ label: 'Gross margin', value: formatPercent(metrics.grossMarginPct) })
    if (metrics.operatingMarginPct !== null)
      items.push({ label: 'Operating margin', value: formatPercent(metrics.operatingMarginPct) })
    if (metrics.netMarginPct !== null)
      items.push({ label: 'Net margin', value: formatPercent(metrics.netMarginPct) })
    if (metrics.fcfMarginPct !== null)
      items.push({ label: 'FCF margin', value: formatPercent(metrics.fcfMarginPct) })
    if (metrics.revenueYoYPct !== null)
      items.push({
        label: 'Revenue YoY',
        value: formatPercent(metrics.revenueYoYPct, true),
        tone: metrics.revenueYoYPct,
      })
    if (metrics.revenueCagrPct !== null)
      items.push({
        label: `Revenue CAGR (${metrics.cagrYears}y)`,
        value: formatPercent(metrics.revenueCagrPct, true),
        tone: metrics.revenueCagrPct,
      })
    if (metrics.liabilityToAssetsPct !== null)
      items.push({
        label: 'Liabilities / Assets',
        value: formatPercent(metrics.liabilityToAssetsPct),
      })
    return items
  }, [metrics])

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 12 }}>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text style={[s.label, { fontSize: 19, color: c.ink }]}>Annual financials</Text>
          <Text style={[s.small, { color: c.muted }]}>SEC · {annual.form} · USD</Text>
        </View>

        {history.length >= 2 && availableSeries.length > 0 ? (
          <View
            style={{
              backgroundColor: c.panel,
              borderColor: c.line,
              borderWidth: 1,
              borderRadius: 18,
              padding: 16,
              gap: 14,
            }}
          >
            <View style={[s.row, { gap: 6, flexWrap: 'wrap' }]}>
              {availableSeries.map((kind) => {
                const active = kind === series
                return (
                  <Pressable
                    key={kind}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSeries(kind)}
                    style={{
                      paddingHorizontal: 11,
                      paddingVertical: 7,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: active ? c.accent : c.line,
                      backgroundColor: active ? c.bg : 'transparent',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: '600',
                        color: active ? c.ink : c.muted,
                      }}
                    >
                      {seriesLabels[kind]}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            <MultiYearBarChart
              history={history}
              kind={series}
              selectedIdx={selectedIdx}
              onSelect={setSelectedIdx}
            />

            {selectedStmt ? (
              <View style={{ gap: 6, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <Text style={[s.small, { color: c.muted }]}>
                    Year ended {selectedStmt.end} ({selectedStmt.form})
                  </Text>
                  <Pressable
                    accessibilityRole="link"
                    onPress={() => onOpenFiling(selectedStmt.url)}
                    style={[s.row, { gap: 4 }]}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: c.accent }}>
                      SEC filing
                    </Text>
                    <ArrowUpRight size={14} color={c.accent} />
                  </Pressable>
                </View>
                {[
                  ['Revenue', selectedStmt.metrics.revenue],
                  ['Gross profit', selectedStmt.metrics.grossProfit],
                  ['Operating income', selectedStmt.metrics.operatingIncome],
                  ['Net income', selectedStmt.metrics.netIncome],
                  ['Operating cash flow', selectedStmt.metrics.operatingCashFlow],
                  ['Free cash flow', statementFcf(selectedStmt)],
                  ['Cash & equivalents', selectedStmt.metrics.cash],
                  ['Assets', selectedStmt.metrics.assets],
                  ['Liabilities', selectedStmt.metrics.liabilities],
                ]
                  .filter(([, val]) => typeof val === 'number' && Number.isFinite(val))
                  .map(([label, val]) => (
                    <View
                      key={String(label)}
                      style={[
                        s.row,
                        {
                          justifyContent: 'space-between',
                          paddingTop: 8,
                          borderTopWidth: 1,
                          borderColor: c.line,
                        },
                      ]}
                    >
                      <Text style={[s.small, { color: c.muted }]}>{label}</Text>
                      <Text style={[s.label, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                        {formatCompactUsd(val as number)}
                      </Text>
                    </View>
                  ))}
                {missingFigures(selectedStmt) ? (
                  <Text style={[s.small, { color: c.muted, paddingTop: 4 }]}>
                    {missingFigures(selectedStmt)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={[s.small, { color: c.muted }]}>
              SEC · {annual.form} · USD · Year ended {annual.end}
            </Text>
            {annual.rows.map((row) => (
              <View
                style={[
                  s.row,
                  {
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    paddingTop: 12,
                    borderTopWidth: 1,
                    borderColor: c.line,
                  },
                ]}
                key={row.label}
              >
                <Text style={[s.small, { color: c.muted }]}>{row.label}</Text>
                <Text style={[s.label, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                  {formatCompactUsd(row.value)}
                </Text>
              </View>
            ))}
            <Link
              label={`View SEC filing · ${annual.filed} ↗`}
              onPress={() => onOpenFiling(annual.url)}
            />
          </View>
        )}
      </View>

      {ratioTiles.length > 0 ? (
        <View style={{ gap: 10 }}>
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <Text style={[s.label, { fontSize: 19, color: c.ink }]}>Key ratios</Text>
            {metrics ? (
              <Text style={[s.small, { color: c.muted }]}>FY{metrics.fiscalYear} audited</Text>
            ) : null}
          </View>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              rowGap: 10,
            }}
          >
            {ratioTiles.map((tile) => (
              <View
                key={tile.label}
                style={{
                  width: twoCol ? '48.4%' : '100%',
                  backgroundColor: c.panel,
                  borderColor: c.line,
                  borderWidth: 1,
                  borderRadius: 14,
                  padding: 13,
                  gap: 4,
                }}
              >
                <Text numberOfLines={1} style={[s.small, { color: c.muted, fontSize: 12.5 }]}>
                  {tile.label}
                </Text>
                <Text
                  style={{
                    fontSize: 19,
                    fontWeight: '700',
                    letterSpacing: -0.4,
                    fontVariant: ['tabular-nums'],
                    color: tile.tone !== undefined ? changeColor(tile.tone, c) : c.ink,
                  }}
                >
                  {tile.value}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {latestStmt ? (
        <ValuationLab
          statement={latestStmt}
          historicalCagrPct={metrics?.revenueCagrPct ?? null}
          currentPrice={currentPrice}
          onOpenFiling={onOpenFiling}
        />
      ) : null}
    </View>
  )
}
