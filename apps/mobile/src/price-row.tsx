import Star from 'lucide-react-native/icons/star'
import { Pressable, Text, useWindowDimensions, View } from 'react-native'
import { ChangeBadge, PriceChart } from './price-chart'
import { s, useColors } from './ui'

type Row = {
  cardWidth?: number
  symbol: string
  name: string
  price?: string
  change?: number | null
  stale?: boolean
  loading?: boolean
  pinned?: boolean
  showTrend: boolean
  trend?: number[]
  hint: string
  open: () => void
}

export function PriceCard({
  cardWidth,
  symbol,
  name,
  price,
  change,
  stale,
  loading,
  pinned,
  showTrend,
  trend,
  hint,
  open,
}: Row) {
  const c = useColors()
  const { width, fontScale } = useWindowDimensions()
  const twoCol = width >= 340 && fontScale <= 1.15
  const hasTrend = showTrend && !stale && !!trend && trend.length >= 2
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={open}
      style={({ pressed }) => ({
        width: cardWidth ?? (twoCol ? '48.4%' : '100%'),
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 16,
        overflow: 'hidden',
        justifyContent: 'space-between',
        opacity: pressed ? 0.72 : 1,
      })}
    >
      <View style={{ paddingHorizontal: 14, paddingTop: 13, paddingBottom: 8, gap: 4 }}>
        <View style={[s.row, { justifyContent: 'space-between', gap: 4 }]}>
          <Text
            numberOfLines={1}
            style={{ fontSize: 13, fontWeight: '600', color: c.muted, letterSpacing: 0.2 }}
          >
            {symbol}
          </Text>
          {pinned ? (
            <Star accessibilityLabel="Pinned" size={12} color={c.accent} fill={c.accent} />
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={{
            fontSize: 16,
            fontWeight: '600',
            color: c.ink,
            letterSpacing: -0.3,
          }}
        >
          {name}
        </Text>
        {loading && !price ? (
          <View
            accessible
            accessibilityLabel="Loading price"
            style={{ gap: 7, paddingVertical: 6 }}
          >
            <View style={{ backgroundColor: c.line, borderRadius: 4, width: 68, height: 13 }} />
            <View style={{ backgroundColor: c.line, borderRadius: 4, width: 84, height: 18 }} />
          </View>
        ) : (
          <>
            <Text
              numberOfLines={1}
              style={{
                fontSize: 14.5,
                fontWeight: '500',
                color: c.muted,
                fontVariant: ['tabular-nums'],
                marginTop: 1,
              }}
            >
              {price ?? 'Unavailable'}
            </Text>
            {price ? <ChangeBadge change={change} stale={stale} size="md" /> : null}
          </>
        )}
      </View>
      {hasTrend && trend ? (
        <View accessible accessibilityLabel="Price trend" style={{ marginTop: 2 }}>
          <PriceChart values={trend} change={change ?? null} card />
        </View>
      ) : (
        <View style={{ height: 12 }} />
      )}
    </Pressable>
  )
}

export function PriceRow({
  symbol,
  name,
  price,
  change,
  stale,
  loading,
  pinned,
  showTrend,
  trend,
  hint,
  open,
}: Row) {
  const c = useColors()
  const hasTrend = showTrend && !stale && !!trend && trend.length >= 2
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={open}
      style={({ pressed }) => [
        s.row,
        {
          flexWrap: 'wrap',
          gap: 8,
          minHeight: 72,
          paddingVertical: 11,
          borderTopWidth: 1,
          borderColor: c.line,
          opacity: pressed ? 0.65 : 1,
        },
      ]}
    >
      <View style={{ flex: 1, minWidth: 82, gap: 3 }}>
        <View style={[s.row, { gap: 5 }]}>
          <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>{symbol}</Text>
          {pinned ? (
            <Star accessibilityLabel="Pinned" size={12} color={c.accent} fill={c.accent} />
          ) : null}
        </View>
        <Text numberOfLines={1} style={[s.small, { color: c.muted }]}>
          {name}
        </Text>
      </View>
      {hasTrend && trend ? (
        <View style={{ width: '28%' }} accessible accessibilityLabel="Price trend">
          <PriceChart values={trend} change={change ?? null} compact />
        </View>
      ) : null}
      <View style={{ minWidth: 96, alignItems: 'flex-end', gap: 3 }}>
        {loading && !price ? (
          <View
            accessible
            accessibilityLabel="Loading price"
            style={{ gap: 7, alignItems: 'flex-end' }}
          >
            <View style={{ backgroundColor: c.line, borderRadius: 4, width: 72, height: 12 }} />
            <View style={{ backgroundColor: c.line, borderRadius: 4, width: 45, height: 10 }} />
          </View>
        ) : (
          <Text
            style={[
              s.label,
              {
                color: stale || !price ? c.muted : c.ink,
                fontSize: 16,
                fontVariant: ['tabular-nums'],
              },
            ]}
          >
            {price ?? 'Unavailable'}
          </Text>
        )}
        {price ? <ChangeBadge change={change} stale={stale} size="sm" /> : null}
      </View>
    </Pressable>
  )
}
