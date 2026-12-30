import { useId, useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import { nearestIndex } from './chart'
import { comparisonPlot, type Pair } from './compare'
import { changeText } from './crypto'
import { s, useColors } from './ui'

const height = 170
const smallHeight = 54

/** The first line is solid mint and the second dashed violet, so color is never the only cue. */
function usePairColors() {
  const c = useColors()
  return [c.accent, c.light ? '#6541BB' : '#BCACFF']
}

export function LineKey({ second = false, width = 22 }: { second?: boolean; width?: number }) {
  const colors = usePairColors()
  return (
    <Svg width={width} height={6}>
      <Line
        x1={1}
        x2={width - 1}
        y1={3}
        y2={3}
        stroke={colors[second ? 1 : 0]}
        strokeWidth={2.5}
        strokeDasharray={second ? '5 3' : undefined}
      />
    </Svg>
  )
}

function useWidth(initial: number) {
  const [width, measure] = useState(initial)
  return [
    width,
    (e: { nativeEvent: { layout: { width: number } } }) =>
      measure(Math.max(32, Math.round(e.nativeEvent.layout.width))),
  ] as const
}

/** The same two lines at card size. The numbers beside it name them, so it has no labels. */
export function PairSpark({ pair }: { pair: Pair }) {
  const c = useColors()
  const colors = usePairColors()
  const [width, measure] = useWidth(240)
  const plot = useMemo(() => comparisonPlot(pair, width, smallHeight), [pair, width])
  return (
    <View
      onLayout={measure}
      style={{ height: smallHeight }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height={smallHeight}>
        <Line
          x1={0}
          x2={width}
          y1={plot.zero}
          y2={plot.zero}
          stroke={c.muted}
          strokeOpacity={0.5}
          strokeDasharray="1.5 6"
          strokeLinecap="round"
        />
        <Path
          d={plot.lines[1].path}
          stroke={colors[1]}
          fill="none"
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeDasharray="5 3"
        />
        <Path
          d={plot.lines[0].path}
          stroke={colors[0]}
          fill="none"
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  )
}

/** Two series on one percentage scale. Hold and drag to read any point. */
export function PairChart({
  pair,
  names,
  label,
  at,
  rest,
  format = changeText,
  since = 'From start',
}: {
  pair: Pair
  names: [string, string]
  /** Spoken name of the chart. */
  label: string
  /** Name of one position, such as its date. */
  at: (index: number) => string
  /** Captions shown under the chart while nothing is selected. */
  rest: [string, string]
  format?: (value: number) => string
  /** What a selected value is measured against. */
  since?: string
}) {
  const c = useColors()
  const colors = usePairColors()
  const [width, measure] = useWidth(280)
  const [selected, select] = useState<number | null>(null)
  const plot = useMemo(() => comparisonPlot(pair, width, height), [pair, width])
  const id = `pair-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const count = pair[0].length
  const index = Math.min(selected ?? count - 1, count - 1)
  const x = plot.lines[0].points[index].x
  const pick = (location: number) => select(nearestIndex(location, 6, width - 6, count))
  const values = pair.map((series) => format(series[index]))
  const position = at(index)
  return (
    <View style={{ gap: 12 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        {names.map((name, i) => (
          <View key={name} style={{ gap: 4 }}>
            <View style={[s.row, { gap: 6 }]}>
              <LineKey second={i === 1} />
              <Text style={[s.label, { color: colors[i] }]}>{name}</Text>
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
        accessibilityLabel={label}
        accessibilityValue={{
          text: `${position}, ${names[0]} ${values[0]}, ${names[1]} ${values[1]}`,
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
        onLayout={measure}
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
                key={names[i]}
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
                key={`end-${names[i]}`}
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
        <Text style={[s.small, { color: c.muted }]}>{selected === null ? rest[0] : position}</Text>
        <Text style={[s.small, { color: c.muted }]}>{selected === null ? rest[1] : since}</Text>
      </View>
    </View>
  )
}
