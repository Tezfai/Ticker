import { Pressable, Text, useWindowDimensions, View } from 'react-native'
import type { MarketOrder } from './market'
import { s, useColors } from './ui'

const options = [
  ['default', 'Default', 'Use default order'],
  ['gainers', 'Gainers', 'Sort by percentage change, highest first'],
  ['losers', 'Losers', 'Sort by percentage change, lowest first'],
  ['symbol', 'A–Z', 'Sort by symbol, A to Z'],
] as const

export function SortControl({
  order,
  onChange,
}: {
  order: MarketOrder
  onChange: (order: MarketOrder) => void
}) {
  const c = useColors()
  const { width, fontScale } = useWindowDimensions()
  const compact = (Math.min(width, 520) - 48) / fontScale < 250
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Sort by"
      style={[
        s.row,
        {
          flexWrap: 'wrap',
          gap: 2,
          padding: 3,
          backgroundColor: c.panel,
          borderWidth: 1,
          borderColor: c.line,
          borderRadius: 14,
        },
      ]}
    >
      {options.map(([value, text, label]) => {
        const active = order === value
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: active }}
            onPress={() => onChange(value)}
            style={({ pressed }) => ({
              flexGrow: 1,
              flexBasis: compact ? '45%' : 'auto',
              minHeight: 44,
              minWidth: 44,
              paddingHorizontal: 6,
              justifyContent: 'center',
              alignItems: 'center',
              backgroundColor: active ? c.tint : 'transparent',
              borderRadius: 10,
              opacity: pressed ? 0.65 : 1,
            })}
          >
            <Text style={[s.small, { fontWeight: '600', color: active ? c.accent : c.muted }]}>
              {text}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
