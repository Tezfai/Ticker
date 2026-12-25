import * as WebBrowser from 'expo-web-browser'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import MessageCircle from 'lucide-react-native/icons/message-circle'
import RefreshCw from 'lucide-react-native/icons/refresh-cw'
import Star from 'lucide-react-native/icons/star'
import UserRound from 'lucide-react-native/icons/user-round'
import { type ReactNode, useState } from 'react'
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native'
import {
  type Asset,
  assets,
  coinSearch,
  oldestQuoteAt,
  parsePrices,
  priceText,
  stalePrice,
  when,
} from './crypto'
import { Attribution, Detail, usePreview, useRefresh } from './crypto-ui'
import { Discussion } from './discussion'
import { parseNews, type Story } from './news'
import { Portfolio } from './portfolio-ui'
import { PriceCard } from './price-row'
import { Markets } from './research-ui'
import { Button, Field, Link, Notice, Screen, s, useColors } from './ui'

const heading = { fontSize: 21, letterSpacing: -0.45, fontWeight: '600' } as const
type Props = {
  userId: string
  username: string
  pins: string[]
  followed: string[]
  onProfile: () => void
  manage: () => void
  onPins: (pins: string[], field?: 'coin_ids' | 'symbols') => Promise<void>
}

function NewsCard({
  story,
  open,
  lead = false,
}: {
  story: Story
  open: () => void
  lead?: boolean
}) {
  const c = useColors()
  const [error, fail] = useState(false)
  return (
    <View
      style={
        lead
          ? { backgroundColor: c.panel, padding: 17, borderRadius: 16, gap: 10 }
          : { borderTopWidth: 1, borderColor: c.line, paddingTop: 15, gap: 8 }
      }
    >
      <Text style={[s.small, { color: c.muted }]}>
        <Text style={{ color: c.ink, fontWeight: '600' }}>{story.source}</Text> ·{' '}
        {when(story.publishedAt)}
      </Text>
      <Pressable
        accessibilityRole="link"
        accessibilityHint="Read the original story"
        onPress={() => void WebBrowser.openBrowserAsync(story.url).catch(() => fail(true))}
        style={[s.row, { alignItems: 'flex-start' }]}
      >
        <Text
          style={{
            flex: 1,
            fontWeight: '600',
            fontSize: lead ? 21 : 17,
            lineHeight: lead ? 27 : 23,
            color: c.ink,
            letterSpacing: -0.35,
          }}
        >
          {story.title}
        </Text>
        <ArrowUpRight size={17} color={c.muted} />
      </Pressable>
      {error ? (
        <Text style={[s.small, { color: c.danger }]}>Couldn’t open the publisher.</Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={open}
        style={[s.row, { minHeight: 44, gap: 7 }]}
      >
        <MessageCircle size={17} color={c.accent} />
        <Text style={[s.label, { color: c.accent }]}>Discuss</Text>
      </Pressable>
    </View>
  )
}

export function Home({ userId, username, pins, followed, onProfile, manage, onPins }: Props) {
  const c = useColors()
  const { width, fontScale } = useWindowDimensions()
  const showTrend = width >= 320 && fontScale <= 1.15
  const { attempt, now, refresh } = useRefresh()
  const crypto = usePreview('crypto', parsePrices, attempt)
  const news = usePreview('news', parseNews, attempt)
  const [tab, setTab] = useState<'Home' | 'Coins' | 'Markets' | 'Portfolio'>('Home')
  const [query, search] = useState('')
  const [asset, select] = useState<Asset>()
  const [story, read] = useState<Story>()
  const [shown, show] = useState(10)
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const rows = crypto.data ?? []
  const prices = new Map(rows.map((q) => [q.id, q]))
  const pinned = Array.from(new Set(pins.filter((id): id is Asset => Object.hasOwn(assets, id))))
  const selected = asset ? prices.get(asset) : undefined
  const active = asset && pinned.includes(asset)
  const list = tab === 'Coins' ? coinSearch(query) : pinned
  async function pin() {
    if (!asset || busy) return
    setBusy(true)
    warn('')
    try {
      await onPins(active ? pinned.filter((id) => id !== asset) : [...pinned, asset])
    } catch {
      warn('Couldn’t save pins. Try again.')
    } finally {
      setBusy(false)
    }
  }
  if (asset)
    return (
      <Screen
        key={asset}
        back={() => {
          select(undefined)
          warn('')
        }}
      >
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.title, { color: c.ink }]}>{assets[asset].symbol}</Text>
          <Pressable
            style={[s.row, { minHeight: 44 }]}
            accessibilityRole="button"
            accessibilityState={{ selected: !!active }}
            onPress={() => void pin()}
            disabled={busy}
          >
            <Star size={19} color={c.accent} fill={active ? c.accent : 'transparent'} />
            <Text style={[s.label, { color: c.accent }]}>{active ? 'Pinned' : 'Pin'}</Text>
          </Pressable>
        </View>
        {error ? <Notice message={error} /> : null}
        {selected ? (
          <Detail quote={selected} now={now} />
        ) : (
          <Text style={[s.body, { color: c.muted }]}>{assets[asset].name} · Price unavailable</Text>
        )}
        {crypto.note ? <Notice message={crypto.note} /> : null}
        <Attribution />
        <Discussion key={asset} topic={`coin:${asset}`} username={username} />
      </Screen>
    )
  if (story)
    return (
      <Screen key={story.id} back={() => read(undefined)}>
        <Text style={[s.small, { color: c.muted }]}>
          {story.source} · {when(story.publishedAt)}
        </Text>
        <Text style={[heading, { color: c.ink, lineHeight: 27 }]}>{story.title}</Text>
        <Link
          label={`Read on ${story.source} ↗`}
          onPress={() =>
            void WebBrowser.openBrowserAsync(story.url).catch(() =>
              warn('Couldn’t open the publisher.'),
            )
          }
        />
        {error ? <Notice message={error} /> : null}
        <Discussion key={story.id} topic={`news:${story.id}`} username={username} />
      </Screen>
    )
  const frame = (body: ReactNode, loading: boolean) => (
    <Screen
      key={tab}
      actions={
        <>
          <Pressable
            accessibilityLabel={tab === 'Markets' ? 'Refresh markets' : 'Refresh prices and news'}
            accessibilityRole="button"
            disabled={loading}
            hitSlop={4}
            style={{ width: 34, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}
            onPress={refresh}
          >
            {loading ? (
              <ActivityIndicator color={c.accent} />
            ) : (
              <RefreshCw size={17} color={c.muted} />
            )}
          </Pressable>
          <Pressable
            accessibilityLabel="Your profile"
            accessibilityRole="button"
            onPress={onProfile}
            style={[s.icon, { borderColor: c.line }]}
          >
            <UserRound size={18} color={c.ink} />
          </Pressable>
        </>
      }
    >
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 5 }]}>
        {(['Home', 'Coins', 'Markets', 'Portfolio'] as const).map((page) => (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: page === tab }}
            key={page}
            onPress={() => setTab(page)}
            style={{
              minHeight: 44,
              justifyContent: 'center',
              borderBottomWidth: 2,
              borderColor: page === tab ? c.accent : 'transparent',
            }}
          >
            <Text
              style={{ color: page === tab ? c.ink : c.muted, fontWeight: '600', fontSize: 16 }}
            >
              {page}
            </Text>
          </Pressable>
        ))}
      </View>
      {body}
    </Screen>
  )
  if (tab === 'Markets')
    return (
      <Markets
        frame={frame}
        username={username}
        followed={followed}
        save={(pins) => onPins(pins, 'symbols')}
        attempt={attempt}
        now={now}
        showTrend={showTrend}
      />
    )
  const oldest = oldestQuoteAt(list, prices)
  return frame(
    tab === 'Portfolio' ? (
      <Portfolio userId={userId} prices={prices} now={now} />
    ) : (
      <>
        {tab === 'Coins' ? (
          <Field
            label="Explore coins"
            placeholder="Search by name or symbol"
            value={query}
            onChangeText={search}
            clearButtonMode="while-editing"
          />
        ) : null}
        <View style={{ gap: 6 }}>
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <Text accessibilityRole="header" style={[heading, { color: c.ink }]}>
              {tab === 'Home' ? 'Pinned coins' : `${list.length} coins`}
            </Text>
            <Link label="Manage pins" onPress={manage} />
          </View>
          <Text style={[s.small, { color: c.muted }]}>
            USD{showTrend ? ' · 7d chart' : ''} · 24h change
            {oldest ? `  ·  ${when(oldest)}` : ''}
          </Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            rowGap: 10,
          }}
        >
          {list.length ? (
            list.map((id) => {
              const q = prices.get(id)
              return (
                <PriceCard
                  key={id}
                  symbol={assets[id].symbol}
                  name={assets[id].name}
                  hint="Opens chart and discussion"
                  price={q && priceText(q.price)}
                  change={q?.change24h}
                  stale={q && stalePrice(q, now)}
                  trend={q?.week}
                  loading={crypto.loading}
                  showTrend={showTrend}
                  open={() => {
                    warn('')
                    select(id)
                  }}
                />
              )
            })
          ) : (
            <Text style={[s.body, { color: c.muted }]}>
              {tab === 'Coins'
                ? 'No coins match your search.'
                : 'Pin a coin to see its price here.'}
            </Text>
          )}
        </View>
        {crypto.note ? <Notice message={crypto.note} /> : null}
        <Attribution />
        {tab === 'Home' ? (
          <>
            <View style={{ gap: 5 }}>
              <Text accessibilityRole="header" style={[heading, { color: c.ink }]}>
                Crypto news
              </Text>
              {news.data ? (
                <Text style={[s.small, { color: c.muted }]}>
                  {news.data.viaFinnhub ? 'Finnhub & RSS' : 'Latest stories'} · Checked{' '}
                  {when(news.data.checkedAt)}
                </Text>
              ) : null}
            </View>
            {news.note || news.data?.partial ? (
              <Notice
                message={news.note || 'Some publishers couldn’t update. Check story dates.'}
              />
            ) : null}
            {!news.data && news.loading ? <ActivityIndicator color={c.accent} /> : null}
            {news.data?.items.slice(0, shown).map((item, i) => (
              <NewsCard
                key={item.id}
                story={item}
                lead={i === 0}
                open={() => {
                  warn('')
                  read(item)
                }}
              />
            ))}
            {(news.data?.items.length ?? 0) > shown ? (
              <Button secondary label="More headlines" onPress={() => show((n) => n + 10)} />
            ) : null}
          </>
        ) : null}
      </>
    ),
    crypto.loading || news.loading,
  )
}
