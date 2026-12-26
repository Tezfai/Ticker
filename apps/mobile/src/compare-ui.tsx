import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Search from 'lucide-react-native/icons/search'
import { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { changeColor } from './colors'
import { compareCoins, comparisonPartner } from './compare'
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
import { PairChart } from './pair-chart'
import { ChangeBadge } from './price-chart'
import { Checkmark, Field, Screen, s, useColors } from './ui'

type Props = {
  initial: Asset
  prices: Map<Asset, Quote>
  now: number
  back: () => void
  open: (id: Asset) => void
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
          <PairChart
            key={other}
            pair={pair}
            names={[a, b]}
            label="Seven-day sample returns"
            at={(index) => `Sample ${index + 1} of ${pair[0].length}`}
            rest={['Drag to inspect', `${pair[0].length} samples`]}
          />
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
