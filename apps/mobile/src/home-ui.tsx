import * as SecureStore from 'expo-secure-store'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { apiOrigin } from './api'
import { EventDetail } from './event-ui'
import { type Feed, type Filing, importanceLabel, latestFeed, loadFeed, rankFeed } from './feed'
import { Button, Link, Notice, Screen, s, useColors } from './ui'

const mutedKey = 'ticker-muted'
const pageSize = 12
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

function Card({
  filing,
  lead,
  followed,
  onOpen,
  onMute,
}: {
  filing: Filing
  lead: boolean
  followed: boolean
  onOpen: () => void
  onMute: () => void
}) {
  const c = useColors()
  const revCount = filing.revisions?.length ?? 1
  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 16,
        padding: lead ? 18 : 15,
        gap: 8,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityHint="Opens the market event page"
        onPress={onOpen}
        style={({ pressed }) => ({ gap: 6, opacity: pressed ? 0.65 : 1 })}
      >
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text style={[s.small, { color: c.muted }]}>
            <Text style={{ color: c.ink, fontWeight: '700' }}>{filing.symbol}</Text>
            {`  ${filing.company}${followed ? ' · Following' : ''}`}
          </Text>
          <ChevronRight size={16} color={c.muted} />
        </View>
        <Text
          style={{
            color: c.ink,
            fontWeight: '600',
            fontSize: lead ? 22 : 17,
            lineHeight: lead ? 28 : 23,
            letterSpacing: -0.3,
          }}
        >
          {filing.title}
        </Text>
        <Text style={[s.small, { color: c.muted }]}>
          {`Form ${filing.form} · ${importanceLabel(filing.importance)} · Filed ${when(filing.filedAt)}`}
          {filing.amended && revCount > 1 ? ` · ${revCount} revisions` : ''}
        </Text>
        {filing.itemLabels && filing.itemLabels.length > 1 ? (
          <Text numberOfLines={1} style={[s.small, { color: c.accent }]}>
            {filing.itemLabels.join(' · ')}
          </Text>
        ) : null}
      </Pressable>
      <View style={{ alignSelf: 'flex-start' }}>
        <Link label={`Mute ${filing.symbol}`} onPress={onMute} />
      </View>
    </View>
  )
}

export function useFilings(attempt: number, enabled = true) {
  const [feed, setFeed] = useState<Feed | null>(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(enabled)
  const [muted, setMuted] = useState<string[]>([])
  useEffect(() => {
    if (!enabled) return
    let active = true
    SecureStore.getItemAsync(mutedKey)
      .then((value) => {
        if (active) setMuted(value ? value.split(',') : [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [enabled])
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt repeats the request
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 45000)
    setLoading(true)
    setFailed(false)
    loadFeed(apiOrigin(), controller.signal)
      .then((data) => {
        if (active) setFeed(data)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
      .finally(() => {
        clearTimeout(timer)
        if (active) setLoading(false)
      })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [attempt, enabled])
  return { feed, failed: enabled && failed, loading: enabled && loading, muted, setMuted }
}

export function StockHome({
  username,
  followed,
  back,
  onOpenStock,
}: {
  username: string
  followed: string[]
  back: () => void
  onOpenStock?: (symbol: string) => void
}) {
  const c = useColors()
  const [selected, setSelected] = useState<Filing | null>(null)
  const [attempt, reload] = useState(0)
  const [latest, setLatest] = useState(false)
  const [shown, setShown] = useState(pageSize)
  const { feed, failed, loading, muted, setMuted } = useFilings(attempt)
  const list = useMemo(
    () => (feed ? (latest ? latestFeed(feed, muted) : rankFeed(feed, followed, muted)) : []),
    [feed, latest, muted, followed],
  )
  function mute(next: string[]) {
    setMuted(next)
    void SecureStore.setItemAsync(mutedKey, next.join(',')).catch(() => {})
  }

  if (selected) {
    return (
      <EventDetail
        key={selected.id}
        eventId={selected.id}
        username={username}
        initial={selected}
        back={() => setSelected(null)}
        onOpenStock={onOpenStock}
        onSelectEvent={setSelected}
      />
    )
  }

  return (
    <Screen back={back}>
      <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
        Market events
      </Text>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        {[false, true].map((value) => (
          <Pressable
            key={String(value)}
            accessibilityRole="button"
            accessibilityState={{ selected: latest === value }}
            onPress={() => {
              setLatest(value)
              setShown(pageSize)
            }}
            style={{
              minHeight: 44,
              justifyContent: 'center',
              paddingHorizontal: 14,
              borderRadius: 12,
              backgroundColor: latest === value ? c.tint : 'transparent',
            }}
          >
            <Text style={[s.label, { color: latest === value ? c.accent : c.muted }]}>
              {value ? 'Latest' : 'For you'}
            </Text>
          </Pressable>
        ))}
        <View style={{ marginLeft: 'auto' }}>
          {loading ? (
            <ActivityIndicator color={c.accent} />
          ) : (
            <Link label="Refresh" onPress={() => reload((n) => n + 1)} />
          )}
        </View>
      </View>
      {failed ? (
        <Notice
          message={
            feed
              ? 'Couldn’t refresh. Showing the events loaded earlier.'
              : 'Events are unavailable. Check that the Ticker API is running, then refresh.'
          }
        />
      ) : null}
      {feed ? (
        <Text style={[s.small, { color: c.muted }]}>
          {`Canonical company events from ${feed.source}. Checked ${when(feed.checkedAt)}.`}
          {feed.unavailable.length ? ` Couldn’t update ${feed.unavailable.join(', ')}.` : ''}
        </Text>
      ) : null}
      {list.slice(0, shown).map((filing, i) => (
        <Card
          key={filing.id}
          filing={filing}
          lead={i === 0}
          followed={followed.includes(filing.symbol)}
          onOpen={() => setSelected(filing)}
          onMute={() => mute([...muted, filing.symbol])}
        />
      ))}
      {feed && !list.length ? (
        <Text style={[s.body, { color: c.muted }]}>No events to show.</Text>
      ) : null}
      {list.length > shown ? (
        <Button secondary label="Show more" onPress={() => setShown((n) => n + pageSize)} />
      ) : null}
      {muted.length ? <Link label={`Unmute ${muted.join(', ')}`} onPress={() => mute([])} /> : null}
    </Screen>
  )
}
