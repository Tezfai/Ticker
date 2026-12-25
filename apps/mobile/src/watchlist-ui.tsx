import ChevronDown from 'lucide-react-native/icons/chevron-down'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Columns from 'lucide-react-native/icons/columns-2'
import Rows from 'lucide-react-native/icons/rows-3'
import Sliders from 'lucide-react-native/icons/sliders-horizontal'
import { useState } from 'react'
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import {
  type Asset,
  assets,
  oldestQuoteAt,
  priceText,
  type Quote,
  stalePrice,
  when,
} from './crypto'
import { Attribution } from './crypto-ui'
import { coinMovers, displaySymbol } from './discovery'
import {
  type Market,
  marketNames,
  marketRows,
  marketStale,
  type parseList,
  sources,
} from './market'
import { PriceCard, PriceRow } from './price-row'
import { Checkmark, Link, Notice, s, useColors } from './ui'

export type Shelf = Market | 'Coins'
type Props = {
  shelf: Shelf
  choose: (shelf: Shelf) => void
  compact: boolean
  toggle: () => void
  manage: () => void
  pins: Asset[]
  followed: string[]
  prices: Map<Asset, Quote>
  quotes?: ReturnType<typeof parseList>
  now: number
  note: string
  loading: boolean
  openCoin: (id: Asset) => void
  openMarket: (market: Market, symbol: string) => void
  explore: () => void
}

export function Watchlist({
  shelf,
  choose,
  compact,
  toggle,
  manage,
  pins,
  followed,
  prices,
  quotes,
  now,
  note,
  loading,
  openCoin,
  openMarket,
  explore,
}: Props) {
  const c = useColors()
  const { width, fontScale } = useWindowDimensions()
  const [menu, setMenu] = useState(false)
  const coins = shelf === 'Coins'
  const rows = coins
    ? pins.map((id) => {
        const q = prices.get(id)
        return {
          ...assets[id],
          price: q && priceText(q.price),
          change: q?.change24h,
          trend: q?.week,
          stale: q && stalePrice(q, now),
          open: () => openCoin(id),
          hint: 'Opens chart and discussion',
          at: q?.updatedAt,
        }
      })
    : marketRows(shelf, '', followed, true).map(([symbol, name]) => {
        const q = quotes?.market === shelf ? quotes.prices.get(symbol) : undefined
        return {
          symbol: displaySymbol(symbol),
          name,
          price: q && (shelf === 'FX' ? q.price.toFixed(4) : priceText(q.price)),
          change: q?.change,
          trend: q?.trend,
          stale: q && marketStale(q.at, now),
          open: () => openMarket(shelf, symbol),
          hint: 'Opens market details',
          at: q?.at,
        }
      })
  const oldest = coins ? oldestQuoteAt(pins, prices) : rows.flatMap((r) => r.at ?? []).sort()[0]
  const trend = coins
    ? 'USD · 7d chart · 24h change'
    : shelf === 'USD'
      ? 'USD · Session'
      : shelf === 'CAD'
        ? 'CAD · Daily close'
        : 'FX · Daily average'
  const asOf = oldest && (coins || shelf === 'USD' ? when(oldest) : oldest)
  const wide = Math.min(520, width) - 48
  const cardWidth =
    rows.length === 1
      ? wide
      : Math.round(
          Math.min(wide, Math.max(154 * fontScale, (wide - (rows.length === 2 ? 10 : 26)) / 2)),
        )
  const LayoutIcon = compact ? Columns : Rows
  const movers = coinMovers(prices, now)
  return (
    <View style={{ gap: 12 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
        <Text
          accessibilityRole="header"
          style={{ fontSize: 23, color: c.ink, fontWeight: '600', letterSpacing: -0.65 }}
        >
          Watchlist
        </Text>
        <View style={[s.row, { gap: 0 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Watchlist market, ${shelf}`}
            accessibilityState={{ expanded: menu }}
            onPress={() => setMenu(!menu)}
            style={[s.row, { minHeight: 44, paddingHorizontal: 8, gap: 5 }]}
          >
            <Text style={[s.label, { color: c.accent }]}>{shelf}</Text>
            <ChevronDown size={16} color={c.accent} />
          </Pressable>
          <Pressable
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={compact ? 'Show cards' : 'Show list'}
            style={{ height: 44, width: 42, alignItems: 'center', justifyContent: 'center' }}
          >
            <LayoutIcon color={c.muted} size={19} />
          </Pressable>
          <Pressable
            onPress={manage}
            accessibilityRole="button"
            accessibilityLabel="Manage pins"
            style={{ height: 44, width: 38, alignItems: 'center', justifyContent: 'center' }}
          >
            <Sliders color={c.muted} size={19} />
          </Pressable>
        </View>
      </View>
      {menu ? (
        <View
          style={{
            backgroundColor: c.panel,
            borderRadius: 16,
            paddingHorizontal: 15,
            paddingVertical: 4,
          }}
        >
          {(['Coins', 'USD', 'CAD', 'FX'] as const).map((key) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: key === shelf }}
              key={key}
              onPress={() => {
                choose(key)
                setMenu(false)
              }}
              style={[s.row, { minHeight: 50, flexWrap: 'wrap' }]}
            >
              <Text style={[s.label, { flex: 1, color: c.ink }]}>
                {key === 'Coins' ? 'Coins' : marketNames[key]}
              </Text>
              <Text style={[s.small, { color: c.muted }]}>
                {key === 'Coins' ? pins.length : marketRows(key, '', followed, true).length} pinned
              </Text>
              <Checkmark selected={shelf === key} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {!rows.length ? (
        <View style={{ backgroundColor: c.panel, borderRadius: 16, padding: 18, gap: 6 }}>
          <Text style={[s.label, { color: c.ink }]}>
            No {coins ? 'coins' : marketNames[shelf].toLowerCase()} pinned
          </Text>
          <View style={{ alignSelf: 'flex-start' }}>
            <Link label="Choose pins" onPress={manage} />
          </View>
        </View>
      ) : (
        <>
          <Text style={{ fontSize: 13, color: c.muted, marginTop: -6 }}>
            {trend}
            {asOf ? ` · ${rows.length > 1 ? 'Oldest ' : ''}${asOf}` : ''}
          </Text>
          {compact ? (
            <View>
              {rows.map((row) => (
                <PriceRow
                  key={row.symbol}
                  {...row}
                  loading={loading}
                  showTrend={width >= 340 && fontScale <= 1.15}
                />
              ))}
            </View>
          ) : (
            <ScrollView
              key={shelf}
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={cardWidth + 10}
              decelerationRate="fast"
              style={{ marginHorizontal: -24 }}
              contentContainerStyle={{ gap: 10, paddingHorizontal: 24 }}
            >
              {rows.map((row) => (
                <PriceCard
                  key={row.symbol}
                  {...row}
                  cardWidth={cardWidth}
                  showTrend
                  loading={loading}
                />
              ))}
            </ScrollView>
          )}
        </>
      )}
      {note ? <Notice message={note} /> : null}
      {coins ? (
        <>
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <Attribution />
            {movers.eligible > 0 ? (
              <Text style={{ fontSize: 12, color: c.muted }}>
                {movers.eligible} tracked{movers.flat ? ` · ${movers.flat} flat` : ''}
              </Text>
            ) : null}
          </View>
          {movers.eligible > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={explore}
              accessibilityLabel={`24 hour movers, ${movers.gainers.length} up, ${movers.flat} flat, ${movers.losers.length} down across ${movers.eligible} fresh coins. Explore movers`}
              style={({ pressed }) => [
                s.row,
                { minHeight: 46, gap: 9, opacity: pressed ? 0.65 : 1, flexWrap: 'wrap' },
              ]}
            >
              <Text style={[s.label, { color: c.ink }]}>24h movers</Text>
              <View style={[s.row, { flex: 1, minWidth: 125, gap: 7 }]}>
                <Text style={[s.small, { color: c.gain, fontWeight: '600' }]}>
                  {movers.gainers.length} ↑
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    height: 6,
                    flex: 1,
                    gap: 2,
                    borderRadius: 3,
                    overflow: 'hidden',
                  }}
                >
                  {movers.gainers.length ? (
                    <View style={{ flex: movers.gainers.length, backgroundColor: c.gain }} />
                  ) : null}
                  {movers.flat ? (
                    <View style={{ flex: movers.flat, backgroundColor: c.muted }} />
                  ) : null}
                  {movers.losers.length ? (
                    <View style={{ flex: movers.losers.length, backgroundColor: c.loss }} />
                  ) : null}
                </View>
                <Text style={[s.small, { color: c.loss, fontWeight: '600' }]}>
                  {movers.losers.length} ↓
                </Text>
              </View>
              <ChevronRight color={c.muted} size={17} />
            </Pressable>
          ) : null}
        </>
      ) : rows.length ? (
        <Text style={[s.small, { color: c.muted }]}>{sources[shelf]}</Text>
      ) : null}
    </View>
  )
}
