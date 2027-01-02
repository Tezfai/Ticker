import * as SecureStore from 'expo-secure-store'
import * as WebBrowser from 'expo-web-browser'
import ArrowUpRight from 'lucide-react-native/icons/arrow-up-right'
import Bookmark from 'lucide-react-native/icons/bookmark'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import FileText from 'lucide-react-native/icons/file-text'
import MessageCircle from 'lucide-react-native/icons/message-circle'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import {
  briefing,
  type Channel,
  decodeSaved,
  type Entry,
  entryTime,
  isStory,
  mentions,
  needsFilings,
  savedLimit,
  toggleSaved,
} from './briefing'
import { type Asset, assets, when } from './crypto'
import { Discussion } from './discussion'
import type { useFilings } from './home-ui'
import type { parseNews, Story } from './news'
import { recordKey, sessionStore } from './sessionStore'
import { Button, Link, Notice, Screen, s, useColors } from './ui'

const store = sessionStore(SecureStore)

export function useReadingList(userId: string) {
  const key = recordKey('reading', userId)
  const [entries, set] = useState<Entry[]>()
  const [busy, pending] = useState(false)
  const [error, warn] = useState('')
  const lock = useRef(false)
  useEffect(() => {
    let active = true
    store
      .getItem(key)
      .then((value) => {
        if (active) set(decodeSaved(value, Date.now()))
      })
      .catch(() => {
        if (active) warn('Couldn’t load saved items. Reopen Ticker to retry.')
      })
    return () => {
      active = false
    }
  }, [key])
  async function toggle(item: Entry) {
    if (!entries || lock.current) return
    if (entries.length >= savedLimit && !entries.some((e) => e.id === item.id)) {
      warn(`Remove a saved item to make room. This device keeps up to ${savedLimit}.`)
      return
    }
    lock.current = true
    pending(true)
    warn('')
    try {
      const next = toggleSaved(entries, item)
      await store.setItem(key, JSON.stringify(next))
      set(next)
    } catch {
      warn('Couldn’t update saved items. Try again.')
    } finally {
      lock.current = false
      pending(false)
    }
  }
  return { entries, busy, error, toggle }
}
type Library = ReturnType<typeof useReadingList>

function Save({ item, library }: { item: Entry; library: Library }) {
  const c = useColors()
  const saved = library.entries?.some((row) => row.id === item.id)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={(saved ? 'Unsave ' : 'Save ') + item.title}
      accessibilityState={{ selected: !!saved }}
      disabled={library.busy || !library.entries}
      onPress={() => void library.toggle(item)}
      style={({ pressed }) => ({
        width: 44,
        minHeight: 44,
        justifyContent: 'center',
        alignItems: 'flex-end',
        opacity: pressed || library.busy ? 0.5 : 1,
      })}
    >
      <Bookmark color={saved ? c.accent : c.muted} fill={saved ? c.accent : 'none'} size={19} />
    </Pressable>
  )
}

function EntryCard({
  item,
  lead,
  open,
  library,
}: {
  item: Entry
  lead: boolean
  open: () => void
  library: Library
}) {
  const c = useColors()
  const [error, fail] = useState(false)
  const tags = isStory(item)
    ? mentions(item.title)
        .slice(0, 3)
        .map((id) => assets[id].symbol)
        .join('  ·  ')
    : item.form
  const Icon = isStory(item) ? ArrowUpRight : ChevronRight
  return (
    <View
      style={
        lead
          ? {
              backgroundColor: c.panel,
              borderRadius: 18,
              paddingHorizontal: 17,
              paddingVertical: 8,
              borderWidth: 1,
              borderColor: c.line,
            }
          : { borderTopWidth: 1, borderColor: c.line, paddingTop: 4 }
      }
    >
      <View style={[s.row, { justifyContent: 'space-between', gap: 4 }]}>
        <Text style={[s.small, { color: c.muted, flexShrink: 1, fontSize: 13 }]}>
          <Text style={{ color: c.ink, fontWeight: '600' }}>
            {isStory(item) ? item.source : `${item.symbol} · SEC`}
          </Text>{' '}
          · {when(entryTime(item))}
        </Text>
        <Save item={item} library={library} />
      </View>
      <Pressable
        accessibilityRole={isStory(item) ? 'link' : 'button'}
        accessibilityHint={
          isStory(item) ? 'Read the original story' : 'Open the filing and discussion'
        }
        onPress={() => {
          if (isStory(item)) {
            fail(false)
            void WebBrowser.openBrowserAsync(item.url).catch(() => fail(true))
          } else open()
        }}
        style={({ pressed }) => [
          s.row,
          { alignItems: 'flex-start', opacity: pressed ? 0.65 : 1, paddingVertical: 4 },
        ]}
      >
        <Text
          style={{
            flex: 1,
            fontWeight: '600',
            fontSize: lead ? 21 : 17,
            lineHeight: lead ? 27 : 23,
            letterSpacing: -0.4,
            color: c.ink,
          }}
        >
          {item.title}
        </Text>
        <Icon size={17} color={c.muted} style={{ marginTop: 4 }} />
      </Pressable>
      {error ? <Notice message="Couldn’t open the publisher." /> : null}
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Pressable
          onPress={open}
          accessibilityRole="button"
          accessibilityHint={item.title}
          style={[s.row, { minHeight: 44, gap: 6 }]}
        >
          {isStory(item) ? (
            <MessageCircle color={c.accent} size={16} />
          ) : (
            <FileText color={c.accent} size={16} />
          )}
          <Text style={[s.label, { color: c.accent, fontSize: 14 }]}>
            {isStory(item) ? 'Discuss' : 'View event'}
          </Text>
        </Pressable>
        {tags ? (
          <Text style={[s.small, { color: c.muted, fontSize: 12, fontWeight: '600' }]}>{tags}</Text>
        ) : null}
      </View>
    </View>
  )
}

export function StoryDetail({
  story,
  library,
  username,
  back,
}: {
  story: Story
  library: Library
  username: string
  back: () => void
}) {
  const c = useColors()
  const [error, fail] = useState(false)
  return (
    <Screen back={back}>
      <View style={{ gap: 8 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.small, { color: c.muted, flexShrink: 1 }]}>
            {story.source} · {when(story.publishedAt)}
          </Text>
          <Save item={story} library={library} />
        </View>
        <Text
          accessibilityRole="header"
          style={{
            fontSize: 24,
            lineHeight: 30,
            fontWeight: '600',
            letterSpacing: -0.5,
            color: c.ink,
          }}
        >
          {story.title}
        </Text>
        <View style={{ alignSelf: 'flex-start' }}>
          <Link
            label={`Read on ${story.source} ↗`}
            onPress={() => {
              fail(false)
              void WebBrowser.openBrowserAsync(story.url).catch(() => fail(true))
            }}
          />
        </View>
        {error || library.error ? (
          <Notice message={library.error || 'Couldn’t open the publisher.'} />
        ) : null}
      </View>
      <Discussion topic={`news:${story.id}`} username={username} />
    </Screen>
  )
}

type Props = {
  channel: Channel
  choose: (channel: Channel) => void
  shown: number
  more: () => void
  news: { data?: ReturnType<typeof parseNews>; loading: boolean; note: string }
  filings: ReturnType<typeof useFilings>
  pins: Asset[]
  followed: string[]
  library: Library
  open: (item: Entry) => void
  retry: () => void
}
export function Briefing({
  channel,
  choose,
  shown,
  more,
  news,
  filings,
  pins,
  followed,
  library,
  open,
  retry,
}: Props) {
  const c = useColors()
  const { feed, muted } = filings
  const saved = channel === 'Saved'
  const rows = briefing(
    channel,
    news.data?.items ?? [],
    feed?.items ?? [],
    pins,
    followed,
    muted,
    library.entries ?? [],
  )
  const usesNews = channel === 'Latest' || channel === 'Following'
  const usesFilings = needsFilings(channel, followed)
  const loading = saved
    ? !library.entries && !library.error
    : (usesNews && news.loading) || (usesFilings && filings.loading)
  const problem =
    usesNews && (news.note || news.data?.partial)
      ? news.note || 'Some publishers couldn’t update. Check story dates.'
      : ''
  const secProblem =
    usesFilings && (filings.failed || feed?.unavailable.length)
      ? 'Some SEC filings couldn’t refresh. Check filing dates.'
      : ''
  return (
    <View style={{ gap: 12 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text
          accessibilityRole="header"
          style={{ color: c.ink, fontSize: 23, fontWeight: '600', letterSpacing: -0.65 }}
        >
          Briefing
        </Text>
        {loading ? <ActivityIndicator color={c.accent} /> : null}
      </View>
      <View
        style={[
          s.row,
          {
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            borderBottomWidth: 1,
            borderColor: c.line,
          },
        ]}
      >
        {(['Latest', 'Following', 'Filings', 'Saved'] as const).map((label) => {
          const active = channel === label
          return (
            <Pressable
              key={label}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => choose(label)}
              style={{
                minHeight: 44,
                justifyContent: 'center',
                borderBottomWidth: 2,
                borderColor: active ? c.accent : 'transparent',
              }}
            >
              <Text style={[s.label, { color: active ? c.ink : c.muted, fontSize: 14 }]}>
                {label}
              </Text>
            </Pressable>
          )
        })}
      </View>
      {saved ? (
        <Text style={[s.small, { color: c.muted }]}>
          Saved on this device · {rows.length} of {savedLimit}
        </Text>
      ) : null}
      {channel === 'Following' ? (
        <Text style={[s.small, { color: c.muted }]}>
          Headlines mentioning pinned coins and filings from pinned US companies.
        </Text>
      ) : null}
      {channel === 'Filings' && feed ? (
        <Text style={[s.small, { color: c.muted }]}>
          SEC EDGAR · Checked {when(feed.checkedAt)}
          {muted.length ? ' · Muted companies hidden' : ''}
        </Text>
      ) : null}
      {library.error ? <Notice message={library.error} /> : null}
      {problem || secProblem ? (
        <View>
          <Notice message={[problem, secProblem].filter(Boolean).join(' ')} />
          <Link label="Try again" disabled={loading} onPress={retry} />
        </View>
      ) : null}
      {!loading && !rows.length && !problem && !secProblem && !library.error ? (
        <Text style={[s.body, { color: c.muted }]}>
          {saved
            ? 'Tap the bookmark on a headline or filing to read it later.'
            : channel === 'Following'
              ? 'No recent matches for your pins. Try Latest or Filings.'
              : 'No recent items.'}
        </Text>
      ) : null}
      {rows.slice(0, shown).map((item, i) => (
        <EntryCard
          key={item.id}
          item={item}
          lead={i === 0}
          library={library}
          open={() => open(item)}
        />
      ))}
      {rows.length > shown ? <Button secondary label="Show more" onPress={more} /> : null}
      {usesNews && news.data ? (
        <Text style={[s.small, { color: c.muted }]}>
          {news.data.viaFinnhub ? 'Finnhub & RSS' : 'Crypto news'} · Checked{' '}
          {when(news.data.checkedAt)}
        </Text>
      ) : null}
    </View>
  )
}
