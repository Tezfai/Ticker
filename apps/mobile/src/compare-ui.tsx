import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Search from 'lucide-react-native/icons/search'
import { useId, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import { nearestIndex } from './chart'
import { changeColor } from './colors'
import { compareCoins, comparisonPartner, comparisonPlot, type Pair } from './compare'
import {
  type Asset,
  assets,
  changeText,
  coinSearch,
  priceText,
  type Quote,
  stalePrice,
  when,
} from './crypto'
import { Attribution } from './crypto-ui'
import { ChangeBadge } from './price-chart'
import { Checkmark, Field, Screen, s, useColors } from './ui'

type Props = {
  initial: Asset
  prices: Map<Asset, Quote>
  now: number
  back: () => void
  open: (id: Asset) => void
}

const height = 170

function Overlay({ pair, symbols }: { pair: Pair; symbols: string[] }) {
  const c = useColors()
  const [width, measure] = useState(280)
  const [selected, select] = useState<number | null>(null)
  const plot = useMemo(() => comparisonPlot(pair, width, height), [pair, width])
  const id = `compare-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const count = pair[0].length
  const index = Math.min(selected ?? count - 1, count - 1)
  const x = plot.lines[0].points[index].x
  const pick = (location: number) => select(nearestIndex(location, 6, width - 6, count))
  const colors = [c.accent, c.light ? '#6541BB' : '#BCACFF']
  const values = pair.map((series) => changeText(series[index]))
  const position = `Sample ${index + 1} of ${count}`
  return (
    <View style={{ gap: 12 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        {symbols.map((symbol, i) => (
          <View key={symbol} style={{ gap: 4 }}>
            <View style={[s.row, { gap: 6 }]}>
              <Svg width={22} height={6}>
                <Line
                  x1={1}
                  x2={21}
                  y1={3}
                  y2={3}
                  stroke={colors[i]}
                  strokeWidth={2.5}
                  strokeDasharray={i ? '5 3' : undefined}
                />
              </Svg>
              <Text style={[s.label, { color: colors[i] }]}>{symbol}</Text>
            </View>
            <Text
              style={{
                color: c.ink,
                fontSize: 23,
                fontWeight: '600',
                letterSpacing: -0.6,
                fontVariant: ['tabular-nums'],
              }}
            >
              {values[i]}
            </Text>
          </View>
        ))}
      </View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Seven-day sample returns"
        accessibilityValue={{
          text: `${position}, ${symbols[0]} ${values[0]}, ${symbols[1]} ${values[1]}`,
        }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          select(
            Math.max(
              0,
              Math.min(count - 1, index + (nativeEvent.actionName === 'increment' ? 1 : -1)),
            ),
          )
        }
        onLayout={(e) => measure(Math.max(32, Math.round(e.nativeEvent.layout.width)))}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
        onResponderRelease={() => select(null)}
        onResponderTerminate={() => select(null)}
        style={{ height }}
      >
        <View pointerEvents="none">
          <Svg width="100%" height={height}>
            <Defs>
              <LinearGradient id={id} x1="0%" x2="0%" y1="0%" y2="100%">
                <Stop offset="0%" stopColor={colors[0]} stopOpacity={0.2} />
                <Stop offset="100%" stopColor={colors[0]} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path
              d={`${plot.lines[0].path} L${width - 6} ${height} L6 ${height} Z`}
              fill={`url(#${id})`}
            />
            <Line
              x1={0}
              x2={width}
              y1={plot.zero}
              y2={plot.zero}
              stroke={c.muted}
              strokeDasharray="2 5"
            />
            {selected !== null ? (
              <Line x1={x} x2={x} y1={0} y2={height} stroke={c.muted} strokeDasharray="2 4" />
            ) : null}
            {plot.lines.map(({ path }, i) => (
              <Path
                key={symbols[i]}
                d={path}
                stroke={colors[i]}
                fill="none"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeDasharray={i ? '6 3' : undefined}
              />
            ))}
            {plot.lines.map(({ points }, i) => (
              <Circle
                key={`end-${symbols[i]}`}
                cx={x}
                cy={points[index].y}
                r={i ? 3 : 5}
                fill={colors[i]}
                stroke={c.panel}
                strokeWidth={1}
              />
            ))}
          </Svg>
        </View>
      </View>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Text style={[s.small, { color: c.muted }]}>
          {selected === null ? 'Drag to inspect' : position}
        </Text>
        <Text style={[s.small, { color: c.muted }]}>
          {selected === null ? `${count} samples` : 'From start'}
        </Text>
      </View>
    </View>
  )
}

export function Compare({ initial, prices, now, back, open }: Props) {
  const c = useColors()
  const [other, setOther] = useState(() => comparisonPartner(initial, prices, now))
  const [query, search] = useState<string | null>(null)
  const first = prices.get(initial)
  const second = prices.get(other)
  const { pair, gap, reason } = useMemo(
    () => compareCoins(first, second, now),
    [first, second, now],
  )
  const a = assets[initial].symbol
  const b = assets[other].symbol
  if (query !== null) {
    const matches = coinSearch(query).filter((id) => id !== initial)
    return (
      <Screen key="picker" back={() => search(null)}>
        <Field
          label={`Compare ${a} with`}
          icon={<Search size={18} color={c.muted} />}
          placeholder="Search by name or symbol"
          value={query}
          onChangeText={search}
          clearButtonMode="while-editing"
        />
        <View>
          {matches.map((id) => {
            const quote = prices.get(id)
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityState={{ checked: id === other }}
                onPress={() => {
                  setOther(id)
                  search(null)
                }}
                style={({ pressed }) => [
                  s.row,
                  {
                    paddingVertical: 12,
                    borderTopWidth: 1,
                    borderColor: c.line,
                    opacity: pressed ? 0.6 : 1,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[s.label, { color: c.ink }]}>{assets[id].symbol}</Text>
                  <Text style={[s.small, { color: c.muted }]}>{assets[id].name}</Text>
                </View>
                <Text style={[s.small, { color: c.muted }]}>
                  {!quote
                    ? 'Unavailable'
                    : stalePrice(quote, now)
                      ? 'Stale'
                      : priceText(quote.price)}
                </Text>
                <Checkmark selected={id === other} />
              </Pressable>
            )
          })}
          {!matches.length ? (
            <Text style={[s.body, { color: c.muted }]}>No other coins match your search.</Text>
          ) : null}
        </View>
      </Screen>
    )
  }
  return (
    <Screen key="compare" back={back}>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
          {a}
        </Text>
        <Text style={[s.label, { color: c.muted }]}>vs</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Change comparison coin, currently ${b}`}
          onPress={() => search('')}
          style={({ pressed }) => [
            s.row,
            {
              gap: 5,
              paddingHorizontal: 12,
              paddingVertical: 4,
              minHeight: 44,
              borderRadius: 12,
              backgroundColor: c.panel,
              borderWidth: 1,
              borderColor: c.line,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Text style={[s.title, { color: c.ink }]}>{b}</Text>
          <ChevronDown color={c.accent} size={20} />
        </Pressable>
      </View>
      <View
        style={{
          backgroundColor: c.panel,
          borderWidth: 1,
          borderColor: c.line,
          borderRadius: 18,
          padding: 16,
          gap: 14,
        }}
      >
        <Text style={[s.label, { color: c.ink }]}>7-day change from first sample</Text>
        {pair ? (
          <Overlay key={other} pair={pair} symbols={[a, b]} />
        ) : (
          <Text style={[s.body, { color: c.muted }]}>{reason}</Text>
        )}
        {pair ? (
          <Text
            style={[
              s.small,
              { color: c.muted, borderTopWidth: 1, borderColor: c.line, paddingTop: 12 },
            ]}
          >
            Both lines start at 0%. Samples follow their original order. Exact times may differ.
          </Text>
        ) : null}
      </View>
      <View>
        <View
          style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', paddingBottom: 10 }]}
        >
          <Text style={[s.label, { color: c.ink }]}>USD prices</Text>
          <Text style={[s.label, { color: c.muted }]}>24h change</Text>
        </View>
        {[initial, other].map((id) => {
          const q = prices.get(id)
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityHint={`Open ${assets[id].name} chart and discussion`}
              onPress={() => open(id)}
              style={({ pressed }) => [
                s.row,
                {
                  borderTopWidth: 1,
                  borderColor: c.line,
                  paddingVertical: 13,
                  flexWrap: 'wrap',
                  opacity: pressed ? 0.65 : 1,
                },
              ]}
            >
              <View style={{ flexGrow: 1, gap: 4 }}>
                <Text style={[s.label, { color: c.ink }]}>
                  {assets[id].symbol} {q ? priceText(q.price) : 'Unavailable'}
                </Text>
                {q ? <Text style={[s.small, { color: c.muted }]}>{when(q.updatedAt)}</Text> : null}
              </View>
              {q ? <ChangeBadge size="sm" change={q.change24h} stale={stalePrice(q, now)} /> : null}
              <ChevronRight size={17} color={c.muted} />
            </Pressable>
          )
        })}
        <View style={{ gap: 4, borderTopWidth: 1, borderColor: c.line, paddingTop: 14 }}>
          <Text style={[s.small, { color: c.muted }]}>
            24h difference · {a} minus {b}
          </Text>
          <Text style={[s.label, { color: changeColor(gap, c) }]}>
            {gap === null ? 'Unavailable' : `${changeText(gap).replace('%', '')} percentage points`}
          </Text>
        </View>
      </View>
      <Attribution />
    </Screen>
  )
}
