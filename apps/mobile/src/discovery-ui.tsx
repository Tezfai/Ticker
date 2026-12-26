import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Search from 'lucide-react-native/icons/search'
import Star from 'lucide-react-native/icons/star'
import { type ReactNode, useState } from 'react'
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native'
import { type Asset, assets, ids, priceText, type Quote, when } from './crypto'
import { Attribution } from './crypto-ui'
import { coinMovers, displaySymbol, searchTicker } from './discovery'
import type { Market } from './market'
import type { Story } from './news'
import { PriceRow } from './price-row'
import { ScreenerPanel } from './screener-ui'
import { Field, Link, Screen, s, useColors } from './ui'

type Side = 'Gainers' | 'Losers'
export type Finder = 'search' | 'screener' | 'quant'
type Props = {
  prices: Map<Asset, Quote>
  now: number
  pins: Asset[]
  followed: string[]
  stories: Story[]
  openCoin: (id: Asset) => void
  openMarket: (section: Market, symbol: string) => void
  openStory: (story: Story) => void
  frame?: (body: ReactNode, loading: boolean) => ReactNode
  loading?: boolean
  back?: () => void
  query?: string
  onQueryChange?: (value: string) => void
  side?: Side
  onSideChange?: (side: Side) => void
  mode: Finder
  onModeChange: (mode: Finder) => void
  /** Content of the Quant Lab tab. */
  lab: ReactNode
}

const heading = { fontSize: 21, letterSpacing: -0.45, fontWeight: '600' } as const
const category = { Crypto: 'Coin', USD: 'US stock', CAD: 'CAD stock', FX: 'FX' }

export function Discovery(props: Props) {
  const { mode } = props
  const [text, setText] = useState('')
  const query = props.query ?? text
  const search = (value: string) => {
    setText(value)
    props.onQueryChange?.(value)
  }
  const c = useColors()
  const body = (
    <>
      <View
        style={[
          s.row,
          {
            gap: 4,
            backgroundColor: c.panel,
            padding: 3,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: c.line,
          },
        ]}
      >
        {(
          [
            ['search', 'Search'],
            ['screener', 'Screener'],
            ['quant', 'Quant Lab'],
          ] as const
        ).map(([key, label]) => {
          const active = mode === key
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => props.onModeChange(key)}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: 11,
                justifyContent: 'center',
                alignItems: 'center',
                backgroundColor: active ? c.bg : 'transparent',
                borderWidth: 1,
                borderColor: active ? c.line : 'transparent',
              }}
            >
              <Text style={[s.label, { color: active ? c.ink : c.muted }]}>{label}</Text>
            </Pressable>
          )
        })}
      </View>
      {mode === 'quant' ? (
        props.lab
      ) : mode === 'screener' ? (
        <ScreenerPanel
          prices={props.prices}
          now={props.now}
          openCoin={props.openCoin}
          openMarket={props.openMarket}
        />
      ) : (
        <>
          <Field
            label="Search Ticker"
            placeholder="Coins, stocks, FX or news"
            icon={<Search color={c.muted} size={19} />}
            value={query}
            onChangeText={search}
            maxLength={100}
            returnKeyType="search"
          />
          {query.trim() ? (
            <Results {...props} key={query} query={query} clear={() => search('')} />
          ) : (
            <Movers {...props} />
          )}
        </>
      )}
    </>
  )
  return props.frame ? (
    props.frame(body, !!props.loading)
  ) : (
    <Screen back={props.back}>{body}</Screen>
  )
}

function Movers({ prices, now, pins, openCoin, loading, side, onSideChange }: Props) {
  const c = useColors()
  const { width, fontScale } = useWindowDimensions()
  const showTrend = width >= 320 && fontScale <= 1.15
  const [selection, setSelection] = useState<Side>()
  const { gainers, losers, eligible, oldest, flat } = coinMovers(prices, now)
  const active = side ?? selection ?? (gainers.length || !losers.length ? 'Gainers' : 'Losers')
  const sorted = active === 'Gainers' ? gainers : losers
  return (
    <View style={{ gap: 14 }}>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={[heading, { color: c.ink }]}>
          24h movers
        </Text>
        {eligible ? (
          <Text style={[s.small, { color: c.muted }]}>
            {eligible} of {ids.length} coins · USD{showTrend ? ' · 7d charts' : ''}
            {flat ? ` · ${flat} flat` : ''}
            {oldest ? `\nOldest quote · ${when(oldest)}` : ''}
          </Text>
        ) : null}
        <Attribution />
      </View>
      {!eligible ? (
        loading ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Text style={[s.body, { color: c.muted }]}>
            No fresh 24h changes available. Search by name or symbol to open an asset.
          </Text>
        )
      ) : (
        <>
          <View
            style={[
              s.row,
              {
                flexWrap: 'wrap',
                gap: 4,
                backgroundColor: c.panel,
                padding: 3,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: c.line,
              },
            ]}
          >
            {(['Gainers', 'Losers'] as const).map((label) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityState={{ selected: active === label }}
                onPress={() => {
                  setSelection(label)
                  onSideChange?.(label)
                }}
                style={[
                  s.row,
                  {
                    minWidth: 116,
                    minHeight: 44,
                    flexGrow: 1,
                    justifyContent: 'center',
                    gap: 7,
                    flexWrap: 'wrap',
                    borderRadius: 11,
                    backgroundColor: active === label ? c.bg : 'transparent',
                    borderColor: active === label ? c.line : 'transparent',
                    borderWidth: 1,
                  },
                ]}
              >
                <Text style={[s.label, { color: active === label ? c.ink : c.muted }]}>
                  {label}
                </Text>
                <Text style={[s.label, { color: label === 'Gainers' ? c.gain : c.loss }]}>
                  {label === 'Gainers' ? gainers.length : losers.length}
                </Text>
              </Pressable>
            ))}
          </View>
          <View>
            {sorted.map(({ id, price, change24h, week }) => (
              <PriceRow
                key={id}
                {...assets[id]}
                hint="Opens chart and discussion"
                price={priceText(price)}
                change={change24h}
                pinned={pins.includes(id)}
                trend={week}
                showTrend={showTrend}
                open={() => openCoin(id)}
              />
            ))}
            {!sorted.length ? (
              <Text style={[s.body, { color: c.muted }]}>
                No {active.toLowerCase()} among the available quotes.
              </Text>
            ) : null}
          </View>
        </>
      )}
    </View>
  )
}

function Results({
  query,
  pins,
  followed,
  stories,
  openCoin,
  openMarket,
  openStory,
  clear,
}: Props & { query: string; clear: () => void }) {
  const c = useColors()
  const [showAll, expand] = useState(false)
  const [limit, more] = useState(6)
  const { instruments, headlines } = searchTicker(query, pins, followed, stories)
  const total = instruments.length + headlines.length
  return (
    <>
      <View>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
            style={[heading, { color: c.ink }]}
          >
            {total === 0 ? 'No matches' : `${total} result${total === 1 ? '' : 's'}`}
          </Text>
          <Link label="Clear" onPress={clear} />
        </View>
        {!total ? (
          <Text style={[s.body, { color: c.muted }]}>
            Try a name, a ticker like BTC, or a currency pair like USD/CAD.
          </Text>
        ) : null}
        {instruments.slice(0, showAll ? instruments.length : 6).map((entry) => (
          <Pressable
            key={`${entry.section}-${entry.symbol}`}
            accessibilityRole="button"
            accessibilityHint="Opens asset details"
            onPress={() =>
              entry.section === 'Crypto'
                ? openCoin(entry.id)
                : openMarket(entry.section, entry.symbol)
            }
            style={({ pressed }) => [
              s.row,
              {
                borderTopWidth: 1,
                borderColor: c.line,
                minHeight: 70,
                paddingVertical: 10,
                opacity: pressed ? 0.6 : 1,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <View style={[s.row, { gap: 6 }]}>
                <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>
                  {displaySymbol(entry.symbol)}
                </Text>
                {entry.pinned ? (
                  <Star accessibilityLabel="Pinned" size={13} color={c.accent} fill={c.accent} />
                ) : null}
              </View>
              <Text numberOfLines={2} style={[s.small, { color: c.muted }]}>
                {entry.name}
              </Text>
            </View>
            <Text style={[s.small, { color: c.muted }]}>{category[entry.section]}</Text>
            <ChevronRight color={c.muted} size={16} />
          </Pressable>
        ))}
        {!showAll && instruments.length > 6 ? (
          <Link label={`Show all ${instruments.length} assets`} onPress={() => expand(true)} />
        ) : null}
      </View>
      {headlines.length ? (
        <View>
          <Text accessibilityRole="header" style={[heading, { color: c.ink, marginBottom: 12 }]}>
            Headlines
          </Text>
          {headlines.slice(0, limit).map((story) => (
            <Pressable
              key={story.id}
              accessibilityRole="button"
              accessibilityHint="Opens story and discussion"
              onPress={() => openStory(story)}
              style={({ pressed }) => [
                s.row,
                {
                  borderTopWidth: 1,
                  borderColor: c.line,
                  paddingVertical: 14,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={[s.small, { color: c.muted }]}>
                  {story.source} · {when(story.publishedAt)}
                </Text>
                <Text style={[s.label, { color: c.ink, lineHeight: 22, fontSize: 17 }]}>
                  {story.title}
                </Text>
              </View>
              <ChevronRight color={c.muted} size={16} />
            </Pressable>
          ))}
          {headlines.length > limit ? (
            <Link label="More headlines" onPress={() => more(limit + 6)} />
          ) : null}
        </View>
      ) : null}
    </>
  )
}
