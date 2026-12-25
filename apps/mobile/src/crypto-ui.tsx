import * as WebBrowser from 'expo-web-browser'
import { useEffect, useState } from 'react'
import { AppState, Pressable, Text, View } from 'react-native'
import { apiOrigin } from './api'
import { cryptoTimeLabels, formatShortDate } from './chart'
import { assets, priceText, type Quote, stalePrice, when } from './crypto'
import { ChangeBadge, PriceChart, type ScrubPoint } from './price-chart'
import { s, useColors } from './ui'

export function Attribution() {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={6}
      onPress={() =>
        void WebBrowser.openBrowserAsync('https://www.coingecko.com/en/api').catch(() => {})
      }
    >
      <Text style={[s.small, { color: c.accent }]}>Powered by CoinGecko ↗</Text>
    </Pressable>
  )
}
export function Detail({ quote, now }: { quote: Quote; now: number }) {
  const c = useColors()
  const [scrub, setScrub] = useState<ScrubPoint | null>(null)
  const { id, price, updatedAt, week, change24h } = quote
  const stale = stalePrice(quote, now)
  const hasChart = week.length >= 2
  const low = hasChart ? Math.min(...week) : 0
  const high = hasChart ? Math.max(...week) : 0
  const time = when(updatedAt)
  const endMs = Date.parse(updatedAt)
  const xTicks =
    hasChart && Number.isFinite(endMs)
      ? [
          formatShortDate(new Date(endMs - 7 * 86400000).toISOString()),
          formatShortDate(new Date(endMs - 3.5 * 86400000).toISOString()),
          formatShortDate(new Date(endMs).toISOString()),
        ]
      : undefined
  const labels = hasChart ? cryptoTimeLabels(week.length, updatedAt) : undefined
  const displayPrice = scrub ? scrub.value : price
  const displayChange = scrub ? scrub.delta : change24h
  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 18,
        overflow: 'hidden',
      }}
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10, gap: 6 }}>
        <Text style={[s.label, { color: c.muted }]}>
          {assets[id].name} · USD{stale ? ' · Stale' : ''}
        </Text>
        <Text
          style={[
            s.title,
            { color: stale && !scrub ? c.muted : c.ink, fontVariant: ['tabular-nums'] },
          ]}
        >
          {priceText(displayPrice)}
        </Text>
        <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
          <ChangeBadge change={displayChange} stale={stale && !scrub} size="lg" />
          <Text style={[s.small, { color: c.muted }]}>
            {scrub ? 'vs. 7d start' : stale ? 'Last known price' : 'Past 24h'}
          </Text>
        </View>
      </View>
      {hasChart ? (
        <View
          accessible
          accessibilityLabel={`Seven day price range from ${priceText(low)} to ${priceText(high)} US dollars`}
        >
          <PriceChart
            values={week}
            change={stale ? null : change24h}
            labels={labels}
            xTicks={xTicks}
            onScrub={setScrub}
          />
        </View>
      ) : (
        <Text style={[s.small, { color: c.muted, paddingHorizontal: 16, paddingVertical: 12 }]}>
          7-day chart unavailable
        </Text>
      )}
      <View
        style={{
          paddingHorizontal: 16,
          paddingTop: 12,
          paddingBottom: 14,
          marginTop: 8,
          gap: 6,
          borderTopWidth: 1,
          borderColor: c.line,
        }}
      >
        {hasChart ? (
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <Text style={[s.small, { color: c.muted }]}>7d range</Text>
            <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
              {priceText(low)} – {priceText(high)}
            </Text>
          </View>
        ) : null}
        <Text style={[s.small, { color: c.muted }]}>
          {stale ? 'Last update' : 'Updated'} {time}
        </Text>
      </View>
    </View>
  )
}

export function usePreview<T>(
  path: string,
  parse: (data: unknown, now: number) => T,
  attempt: number,
) {
  const [data, setData] = useState<T>()
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt triggers reload
  useEffect(() => {
    if (!__DEV__) {
      setNote('Available in private development.')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 15000)
    async function load() {
      setLoading(true)
      setNote('')
      const origin = apiOrigin()
      if (!origin) throw new Error()
      const response = await fetch(`${origin}/v1/${path}`, {
        signal: controller.signal,
        cache: 'no-store',
        redirect: 'error',
      })
      if (!active) return
      if (response.status === 404) {
        setData(undefined)
        setNote('Source not configured.')
        return
      }
      if (response.status === 429) {
        setNote('Refresh paused. Try again later.')
        return
      }
      if (response.status === 503 && path.startsWith('markets/')) {
        setNote('Market prices couldn’t update. Check the quote dates or try again later.')
        return
      }
      if (!response.ok) throw new Error()
      const result = parse(await response.json(), Date.now())
      if (active) setData(result)
    }
    load()
      .catch(() => {
        if (active) setNote('Couldn’t refresh. Check your connection.')
      })
      .finally(() => {
        clearTimeout(timer)
        if (active) setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
      clearTimeout(timer)
    }
  }, [attempt, path, parse])
  return { data, note, loading }
}
export function useRefresh() {
  const [attempt, reload] = useState(0)
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        tick(Date.now())
        reload((n) => n + 1)
      }
    })
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') reload((n) => n + 1)
    }, 300000)
    const clock = setInterval(() => tick(Date.now()), 15000)
    return () => {
      sub.remove()
      clearInterval(timer)
      clearInterval(clock)
    }
  }, [])
  return { attempt, now, refresh: () => reload((n) => n + 1) }
}
