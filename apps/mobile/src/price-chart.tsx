import ArrowDown from 'lucide-react-native/icons/arrow-down'
import ArrowUp from 'lucide-react-native/icons/arrow-up'
import { useId, useMemo, useRef, useState } from 'react'
import { PanResponder, Text, View } from 'react-native'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { buildMarketLine, formatShortDate, nearestIndex } from './chart'
import { changeColor } from './colors'
import { changeText, priceColor } from './crypto'
import { s, useColors } from './ui'

export function ChangeBadge({
  change,
  stale = false,
  size = 'md',
}: {
  change: number | null | undefined
  stale?: boolean
  size?: 'sm' | 'md' | 'lg'
}) {
  const c = useColors()
  const effective = stale ? null : (change ?? null)
  const color = changeColor(effective, c)
  const dir = effective && effective !== 0 ? (effective > 0 ? 'up' : 'down') : null
  const fontSize = size === 'lg' ? 20 : size === 'md' ? 18 : 14
  const badgeSize = size === 'lg' ? 22 : size === 'md' ? 20 : 16
  const iconSize = size === 'lg' ? 13 : size === 'md' ? 12 : 10
  const Arrow = dir === 'up' ? ArrowUp : ArrowDown
  return (
    <View style={[s.row, { gap: size === 'sm' ? 5 : 7 }]}>
      <Text
        numberOfLines={1}
        style={{
          fontSize,
          fontWeight: '700',
          letterSpacing: -0.4,
          color,
          fontVariant: ['tabular-nums'],
        }}
      >
        {stale ? 'Stale' : changeText(effective)}
      </Text>
      {dir ? (
        <View
          accessible={false}
          style={{
            width: badgeSize,
            height: badgeSize,
            borderRadius: badgeSize / 2,
            backgroundColor: color,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Arrow size={iconSize} strokeWidth={2.8} color={c.light ? '#FFFFFF' : '#141519'} />
        </View>
      ) : null}
    </View>
  )
}

export type ScrubPoint = {
  index: number
  value: number
  delta: number | null
  label?: string
}

type PriceChartProps = {
  values: number[]
  change: number | null
  compact?: boolean
  card?: boolean
  labels?: string[]
  xTicks?: string[]
  interactive?: boolean
  onScrub?: (point: ScrubPoint | null) => void
}

const ROW_HEIGHT = 44
const CARD_HEIGHT = 54
const DETAIL_HEIGHT = 224
const DETAIL_PAD_TOP = 16
const DETAIL_PAD_BOTTOM = 26

export function PriceChart({
  values,
  change,
  compact = false,
  card = false,
  labels,
  xTicks,
  interactive = true,
  onScrub,
}: PriceChartProps) {
  const c = useColors()
  const mini = compact || card
  const height = card ? CARD_HEIGHT : compact ? ROW_HEIGHT : DETAIL_HEIGHT
  const [measuredWidth, setMeasuredWidth] = useState(card ? 160 : compact ? 92 : 320)
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const color = priceColor(change, c.muted, c.light)
  // A list can contain many independently colored gradients in the same document.
  const id = `price-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  const frame = useMemo(
    () =>
      mini
        ? {
            width: Math.max(48, measuredWidth),
            height,
            padLeft: 0,
            padRight: 0,
            padTop: card ? 7 : 5,
            padBottom: 4,
          }
        : {
            width: Math.max(140, measuredWidth),
            height: DETAIL_HEIGHT,
            padLeft: 0,
            padRight: 4,
            padTop: DETAIL_PAD_TOP,
            padBottom: DETAIL_PAD_BOTTOM,
          },
    [mini, card, height, measuredWidth],
  )

  const line = useMemo(() => buildMarketLine(values, frame, { maxPoints: 200 }), [values, frame])

  const metaRef = useRef({
    left: 0,
    right: 1,
    points: [] as { value: number; index: number }[],
    labels: undefined as string[] | undefined,
    enabled: false,
    onScrub: undefined as PriceChartProps['onScrub'],
  })
  metaRef.current = {
    left: line?.plotLeft ?? 0,
    right: line?.plotRight ?? 1,
    points: line?.points ?? [],
    labels,
    enabled: !mini && interactive,
    onScrub,
  }

  function selectAt(locationX: number) {
    const m = metaRef.current
    if (!m.enabled || m.points.length < 2) return
    const idx = nearestIndex(locationX, m.left, m.right, m.points.length)
    setActiveIndex(idx)
    if (m.onScrub) {
      const pt = m.points[idx]
      const first = m.points[0].value
      const delta = first > 0 ? ((pt.value - first) / first) * 100 : null
      m.onScrub({ index: pt.index, value: pt.value, delta, label: m.labels?.[pt.index] })
    }
  }

  function clearScrub() {
    setActiveIndex(null)
    metaRef.current.onScrub?.(null)
  }

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => metaRef.current.enabled,
      onMoveShouldSetPanResponder: (_, g) =>
        metaRef.current.enabled && Math.abs(g.dx) > 3 && Math.abs(g.dx) >= Math.abs(g.dy),
      onPanResponderTerminationRequest: (_, g) => Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderGrant: (e) => selectAt(e.nativeEvent.locationX),
      onPanResponderMove: (e) => selectAt(e.nativeEvent.locationX),
      onPanResponderRelease: () => clearScrub(),
      onPanResponderTerminate: () => clearScrub(),
    }),
  ).current

  if (!line) return null

  if (mini) {
    return (
      <View
        style={{ width: '100%', height }}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width)
          if (w > 0 && Math.abs(w - measuredWidth) >= 2) setMeasuredWidth(w)
        }}
      >
        <Svg width={frame.width} height={height} viewBox={`0 0 ${frame.width} ${height}`}>
          <Defs>
            <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={color} stopOpacity={c.light ? 0.24 : 0.38} />
              <Stop offset="55%" stopColor={color} stopOpacity={c.light ? 0.08 : 0.14} />
              <Stop offset="100%" stopColor={color} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={line.areaPath} fill={`url(#${id})`} />
          <Line
            x1={0}
            y1={line.firstY}
            x2={frame.width}
            y2={line.firstY}
            stroke={c.muted}
            strokeOpacity={c.light ? 0.45 : 0.48}
            strokeWidth={1.4}
            strokeDasharray="1.5 6"
            strokeLinecap="round"
          />
          <Path
            d={line.linePath}
            fill="none"
            stroke={color}
            strokeWidth={1.8}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </Svg>
      </View>
    )
  }

  const scrubbed =
    activeIndex !== null && activeIndex >= 0 && activeIndex < line.points.length
      ? line.points[activeIndex]
      : null
  const scrubLabel = scrubbed && labels?.[scrubbed.index]
  const pillHalf = 74
  const pillLeft = scrubbed
    ? Math.max(8, Math.min(frame.width - pillHalf * 2 - 8, scrubbed.x - pillHalf))
    : 0

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{ width: '100%', height: DETAIL_HEIGHT, position: 'relative' }}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width)
          if (w > 0 && Math.abs(w - measuredWidth) >= 2) setMeasuredWidth(w)
        }}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={{ flex: 1 }}>
          <Svg
            width={frame.width}
            height={DETAIL_HEIGHT}
            viewBox={`0 0 ${frame.width} ${DETAIL_HEIGHT}`}
          >
            <Defs>
              <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
                <Stop offset="0%" stopColor={color} stopOpacity={c.light ? 0.24 : 0.38} />
                <Stop offset="55%" stopColor={color} stopOpacity={c.light ? 0.08 : 0.14} />
                <Stop offset="100%" stopColor={color} stopOpacity={c.light ? 0 : 0.01} />
              </LinearGradient>
            </Defs>
            <Path d={line.areaPath} fill={`url(#${id})`} />
            <Line
              x1={0}
              y1={line.firstY}
              x2={frame.width}
              y2={line.firstY}
              stroke={c.muted}
              strokeOpacity={c.light ? 0.5 : 0.52}
              strokeWidth={1.6}
              strokeDasharray="1.5 7"
              strokeLinecap="round"
            />
            <Path
              d={line.linePath}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {scrubbed ? (
              <>
                <Line
                  x1={scrubbed.x}
                  y1={4}
                  x2={scrubbed.x}
                  y2={DETAIL_HEIGHT - 4}
                  stroke={c.muted}
                  strokeOpacity={0.85}
                  strokeWidth={2}
                  strokeDasharray="1.5 7"
                  strokeLinecap="round"
                />
                <Circle cx={scrubbed.x} cy={scrubbed.y} r={5.5} fill={color} />
              </>
            ) : (
              <Circle cx={line.lastX} cy={line.lastY} r={3.25} fill={color} />
            )}
          </Svg>
        </View>
        {scrubbed && scrubLabel ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              bottom: 2,
              left: pillLeft,
              minWidth: pillHalf * 2,
              alignItems: 'center',
              backgroundColor: c.light ? '#1D2025' : '#181A20',
              borderColor: c.light ? '#1D2025' : '#30343D',
              borderWidth: 1,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 5,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: '#F6F7F8',
                fontVariant: ['tabular-nums'],
              }}
            >
              {scrubLabel}
            </Text>
          </View>
        ) : null}
      </View>

      {xTicks && xTicks.length >= 2 ? (
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            opacity: scrubbed ? 0.35 : 1,
          }}
        >
          {xTicks.map((label, idx) => (
            <Text
              key={['start', 'mid', 'end'][idx] ?? label}
              style={{ fontSize: 11.5, color: c.muted, fontVariant: ['tabular-nums'] }}
            >
              {label}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}

export type CandleItem = {
  date: string
  open: number
  high: number
  low: number
  close: number
}

export function CandleChart({
  items,
  xTicks,
  onScrub,
}: {
  items: CandleItem[]
  xTicks?: string[]
  onScrub?: (item: CandleItem | null) => void
}) {
  const c = useColors()
  const [measuredWidth, setMeasuredWidth] = useState(320)
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  const width = Math.max(140, measuredWidth)
  const plotLeft = 6
  const plotRight = Math.max(plotLeft + 1, width - 6)
  const plotTop = DETAIL_PAD_TOP
  const plotBottom = DETAIL_HEIGHT - DETAIL_PAD_BOTTOM
  const plotWidth = plotRight - plotLeft
  const plotHeight = plotBottom - plotTop

  const high = items.length ? Math.max(...items.map((p) => p.high)) : 0
  const low = items.length ? Math.min(...items.map((p) => p.low)) : 0
  const span = high - low
  const yOf = (v: number) =>
    span === 0 ? plotTop + plotHeight / 2 : plotTop + ((high - v) / span) * plotHeight
  const step = plotWidth / Math.max(1, items.length)
  const bodyW = Math.max(2.2, Math.min(8.5, step * 0.62))

  const metaRef = useRef({
    left: plotLeft,
    right: plotRight,
    items,
    onScrub,
  })
  metaRef.current = { left: plotLeft, right: plotRight, items, onScrub }

  function selectAt(locationX: number) {
    const m = metaRef.current
    if (m.items.length < 1) return
    const idx = nearestIndex(locationX, m.left, m.right, m.items.length)
    setActiveIndex(idx)
    m.onScrub?.(m.items[idx] ?? null)
  }

  function clearScrub() {
    setActiveIndex(null)
    metaRef.current.onScrub?.(null)
  }

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 3 && Math.abs(g.dx) >= Math.abs(g.dy),
      onPanResponderTerminationRequest: (_, g) => Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderGrant: (e) => selectAt(e.nativeEvent.locationX),
      onPanResponderMove: (e) => selectAt(e.nativeEvent.locationX),
      onPanResponderRelease: () => clearScrub(),
      onPanResponderTerminate: () => clearScrub(),
    }),
  ).current

  if (items.length < 2) return null

  const lastCloseY = yOf(items[items.length - 1].close)
  const active =
    activeIndex !== null && activeIndex >= 0 && activeIndex < items.length
      ? items[activeIndex]
      : null
  const activeX = activeIndex !== null ? plotLeft + step * (activeIndex + 0.5) : 0
  const pillHalf = 48
  const pillLeft = Math.max(8, Math.min(width - pillHalf * 2 - 8, activeX - pillHalf))

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{ width: '100%', height: DETAIL_HEIGHT, position: 'relative' }}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width)
          if (w > 0 && Math.abs(w - measuredWidth) >= 2) setMeasuredWidth(w)
        }}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={{ flex: 1 }}>
          <Svg width={width} height={DETAIL_HEIGHT} viewBox={`0 0 ${width} ${DETAIL_HEIGHT}`}>
            <Line
              x1={0}
              y1={lastCloseY}
              x2={width}
              y2={lastCloseY}
              stroke={c.muted}
              strokeOpacity={c.light ? 0.5 : 0.52}
              strokeWidth={1.6}
              strokeDasharray="1.5 7"
              strokeLinecap="round"
            />
            {activeIndex !== null && activeIndex >= 0 && activeIndex < items.length ? (
              <Line
                x1={activeX}
                y1={4}
                x2={activeX}
                y2={DETAIL_HEIGHT - 4}
                stroke={c.muted}
                strokeOpacity={0.85}
                strokeWidth={2}
                strokeDasharray="1.5 7"
                strokeLinecap="round"
              />
            ) : null}
            {items.map((p, i) => {
              const cx = plotLeft + step * (i + 0.5)
              const color = changeColor(p.close - p.open, c)
              return (
                <Path
                  key={`${p.date}-w`}
                  d={`M${cx.toFixed(2)} ${yOf(p.high).toFixed(2)} V${yOf(p.low).toFixed(2)}`}
                  stroke={color}
                  strokeWidth={1.15}
                  strokeLinecap="round"
                />
              )
            })}
            {items.map((p, i) => {
              const cx = plotLeft + step * (i + 0.5)
              const color = changeColor(p.close - p.open, c)
              const bodyTop = yOf(Math.max(p.open, p.close))
              const bodyBottom = yOf(Math.min(p.open, p.close))
              const bodyH = Math.max(1.6, bodyBottom - bodyTop)
              return (
                <Rect
                  key={`${p.date}-b`}
                  x={cx - bodyW / 2}
                  y={bodyTop}
                  width={bodyW}
                  height={bodyH}
                  rx={1.2}
                  fill={color}
                />
              )
            })}
          </Svg>
        </View>
        {active ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              bottom: 2,
              left: pillLeft,
              minWidth: pillHalf * 2,
              alignItems: 'center',
              backgroundColor: c.light ? '#1D2025' : '#181A20',
              borderColor: c.light ? '#1D2025' : '#30343D',
              borderWidth: 1,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 5,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                fontWeight: '600',
                color: '#F6F7F8',
                fontVariant: ['tabular-nums'],
              }}
            >
              {formatShortDate(active.date)}
            </Text>
          </View>
        ) : null}
      </View>

      {xTicks && xTicks.length >= 2 ? (
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            opacity: active ? 0.35 : 1,
          }}
        >
          {xTicks.map((label, idx) => (
            <Text
              key={['start', 'mid', 'end'][idx] ?? label}
              style={{ fontSize: 11.5, color: c.muted, fontVariant: ['tabular-nums'] }}
            >
              {label}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  )
}
