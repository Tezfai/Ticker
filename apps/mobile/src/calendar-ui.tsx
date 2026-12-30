import * as WebBrowser from 'expo-web-browser'
import CalendarDays from 'lucide-react-native/icons/calendar-days'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import ExternalLink from 'lucide-react-native/icons/external-link'
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import {
  agenda,
  awayText,
  byMonth,
  type Item,
  localDay,
  parseCalendar,
  rangeText,
  type View as Which,
} from './calendar'
import { usePreview } from './crypto-ui'
import { Card, Choice, Section, StyledText } from './quant-parts'
import { Heading, Link, Notice, Screen, s, useColors } from './ui'

const views = [
  { key: 'mine', label: 'For you' },
  { key: 'companies', label: 'Companies' },
  { key: 'economy', label: 'Economy' },
] as const

/** The whole calendar, so that no request says what is held. Asks again while dates come in. */
export function useCalendar(attempt: number, enabled = true) {
  const [beat, next] = useState(0)
  const result = usePreview('calendar', parseCalendar, attempt + beat, enabled)
  const { data } = result
  useEffect(() => {
    if (!enabled || !data?.warming) return
    const timer = setTimeout(() => next((n) => n + 1), 8000)
    return () => clearTimeout(timer)
  }, [enabled, data])
  return result
}
export type CalendarHandle = ReturnType<typeof useCalendar>

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })

/** The day in a box beside each event, so that the eye can run down the dates. */
function Day({ date }: { date: string }) {
  const c = useColors()
  return (
    <View accessible={false} style={{ width: 40, alignItems: 'center' }}>
      <Text maxFontSizeMultiplier={1.3} style={{ fontSize: 11.5, color: c.muted }}>
        {weekday.format(Date.parse(date))}
      </Text>
      <Text
        maxFontSizeMultiplier={1.3}
        style={{ fontSize: 20, fontWeight: '600', color: c.ink, fontVariant: ['tabular-nums'] }}
      >
        {Number(date.slice(8))}
      </Text>
    </View>
  )
}

function Event({
  item,
  today,
  openStock,
}: {
  item: Item
  today: string
  openStock: (symbol: string) => void
}) {
  const c = useColors()
  const stock = 'symbol' in item
  const Icon = stock ? ChevronRight : ExternalLink
  return (
    <Pressable
      accessibilityRole={stock ? 'button' : 'link'}
      accessibilityLabel={`${item.title}, ${rangeText(item.from, item.to)}, ${awayText(item.from, item.to, today)}. ${item.note}`}
      accessibilityHint={stock ? 'Opens the stock' : `Opens the schedule of the ${item.source}`}
      onPress={() => {
        if (stock) openStock(item.symbol)
        else void WebBrowser.openBrowserAsync(item.url).catch(() => {})
      }}
      style={({ pressed }) => [
        s.row,
        {
          gap: 14,
          alignItems: 'flex-start',
          paddingVertical: 13,
          borderTopWidth: 1,
          borderColor: c.line,
          opacity: pressed ? 0.65 : 1,
        },
      ]}
    >
      <Day date={item.date} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[s.label, { color: c.ink }]}>{item.title}</Text>
        {!stock && item.why ? <Text style={[s.small, { color: c.muted }]}>{item.why}</Text> : null}
        <Text style={[s.small, { color: c.muted }]}>
          <Text style={{ color: c.accent, fontWeight: '600' }}>
            {awayText(item.from, item.to, today)}
          </Text>
          {` · ${item.note}`}
        </Text>
      </View>
      <Icon size={16} color={c.muted} style={{ marginTop: 3 }} />
    </Pressable>
  )
}

export function CalendarPage({
  calendar,
  mine,
  now,
  back,
  refresh,
  openStock,
}: {
  calendar: CalendarHandle
  /** Stocks held or pinned. */
  mine: string[]
  now: number
  back: () => void
  refresh: () => void
  openStock: (symbol: string) => void
}) {
  const c = useColors()
  const [view, setView] = useState<Which>('mine')
  const [all, showAll] = useState(false)
  const { data, loading, note } = calendar
  const today = localDay(now)
  const items = data ? agenda(data, view, mine, today) : []
  const limit = localDay(now + 75 * 86400000)
  const near = items.filter((x) => x.date <= limit)
  const shown = all ? items : near
  const known = new Set(data?.companies.map((x) => x.symbol))
  const without = mine.filter((x) => !known.has(x)).map((x) => x.replace('.TRT', ''))
  return (
    <Screen back={back} onRefresh={refresh} refreshing={loading && !data?.warming}>
      <Heading
        title="Calendar"
        note="Days when prices often move: company results, interest rate decisions and economic reports."
      />
      <Choice options={views} value={view} onChange={setView} />
      {view === 'mine' && data ? (
        !mine.length ? (
          <StyledText>
            Pin a stock or add one to Portfolio, and its results date will show here.
          </StyledText>
        ) : without.length ? (
          <StyledText>
            {data.warming
              ? `Still gathering dates for ${without.join(', ')}.`
              : `No date yet for ${without.join(', ')}.`}
          </StyledText>
        ) : null
      ) : view === 'companies' && data?.warming ? (
        <StyledText>Still gathering dates. More will appear in about a minute.</StyledText>
      ) : null}
      {!data ? (
        loading ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Notice message={note || 'The calendar is unavailable. Pull to retry.'} />
        )
      ) : (
        byMonth(shown).map((month) => (
          <Section key={month.name} title={month.name}>
            <View>
              {month.items.map((item) => (
                <Event key={item.key} item={item} today={today} openStock={openStock} />
              ))}
            </View>
          </Section>
        ))
      )}
      {items.length > near.length ? (
        <Link
          label={all ? 'Show fewer dates' : `Show ${items.length - near.length} later dates`}
          onPress={() => showAll(!all)}
        />
      ) : null}
      {data ? (
        <StyledText>
          Results dates are estimates from Finnhub and Alpha Vantage. A range means the two
          disagree. Check the company’s own announcement before relying on one. Economic dates come
          from the official 2027 schedules, checked on December 30, 2026.
        </StyledText>
      ) : null}
    </Screen>
  )
}

/** The next few dates on another screen, leading to the whole calendar. */
export function ComingUp({
  calendar,
  mine,
  now,
  count,
  onlyMine = false,
  open,
}: {
  calendar: CalendarHandle
  mine: string[]
  now: number
  count: number
  /** Leave out economic dates. */
  onlyMine?: boolean
  open: () => void
}) {
  const c = useColors()
  const today = localDay(now)
  const { data } = calendar
  const items = useMemo(
    () =>
      data
        ? agenda(data, 'mine', mine, today)
            .filter((x) => !onlyMine || 'symbol' in x)
            .slice(0, count)
        : [],
    [data, mine, today, onlyMine, count],
  )
  if (!data) return null
  return (
    <Card onPress={open} hint="Opens the calendar">
      <View style={s.row}>
        <CalendarDays size={18} color={c.accent} />
        <Text style={[s.label, { color: c.ink, fontSize: 17, flex: 1 }]}>Coming up</Text>
        <ChevronRight size={18} color={c.muted} />
      </View>
      {items.map((x) => (
        <View key={x.key} style={[s.row, { justifyContent: 'space-between' }]}>
          <Text numberOfLines={2} style={[s.small, { color: c.ink, flex: 1 }]}>
            {x.title}
          </Text>
          <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
            {rangeText(x.from, x.to)}
          </Text>
        </View>
      ))}
      {!items.length ? (
        <StyledText>
          {data.warming ? 'Gathering results dates…' : 'Company results and economic dates.'}
        </StyledText>
      ) : null}
    </Card>
  )
}

/** The next results date on a stock's own page. */
export function NextResults({
  symbol,
  attempt,
  now,
}: {
  symbol: string
  attempt: number
  now: number
}) {
  const c = useColors()
  const today = localDay(now)
  const { data } = useCalendar(attempt)
  const next = data?.companies.find((x) => x.symbol === symbol && x.to >= today)
  if (!next) return null
  return (
    <View
      accessible
      style={[
        s.row,
        { gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.line },
      ]}
    >
      <CalendarDays size={19} color={c.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.label, { color: c.ink }]}>
          Next results expected {rangeText(next.from, next.to)}
        </Text>
        <Text style={[s.small, { color: c.muted }]}>
          {awayText(next.from, next.to, today)} ·{' '}
          {next.sources.length < 2
            ? `Estimate from ${next.sources[0]} only`
            : next.from === next.to
              ? 'Two sources agree on this estimate'
              : 'Two sources give different dates'}
        </Text>
      </View>
    </View>
  )
}
