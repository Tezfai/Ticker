import * as WebBrowser from 'expo-web-browser'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import SlidersHorizontal from 'lucide-react-native/icons/sliders-horizontal'
import Star from 'lucide-react-native/icons/star'
import { type ReactNode, useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { apiOrigin } from './api'
import { axisDates, formatChartValue, formatShortDate } from './chart'
import { changeColor } from './colors'
import { stockTopic } from './community'
import { changeText, priceText, when } from './crypto'
import { usePreview } from './crypto-ui'
import { Discussion } from './discussion'
import { EventDetail } from './event-ui'
import { type Filing, importanceLabel, loadSecurityEvents, type SecurityEvents } from './feed'
import { StockHome } from './home-ui'
import {
  catalog,
  dailyChange,
  type Market,
  marketNames,
  marketRows,
  marketStale,
  parseList,
  sources,
} from './market'
import { MarketSummary, useMarketSummary } from './market-ui'
import { maxSymbols, toggle } from './model'
import {
  CandleChart,
  type CandleItem,
  ChangeBadge,
  PriceChart,
  type ScrubPoint,
} from './price-chart'
import { PriceCard } from './price-row'
import { Button, Checkmark, Field, Heading, Link, Notice, Screen, s, useColors } from './ui'

type Point = { date: string; close: number; open?: number; high?: number; low?: number }
type Result = {
  symbol: string
  currency: 'USD' | 'CAD'
  history: Point[]
  disputed: boolean
  quote: { price: number; change: number | null; at: string } | null
  annual: {
    form: string
    end: string
    filed: string
    url: string
    rows: { label: string; value: number }[]
  } | null
}
const positive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0
function parseResult(input: unknown) {
  const r = input as Result
  if (
    !r ||
    !['USD', 'CAD'].includes(r.currency) ||
    !Array.isArray(r.history) ||
    r.history.length > 100 ||
    r.history.some(
      (b) =>
        !positive(b.close) ||
        !Number.isFinite(Date.parse(b.date)) ||
        (b.open !== undefined && (!positive(b.open) || !positive(b.low) || !positive(b.high))),
    )
  )
    throw new Error()
  if (
    r.quote &&
    (!positive(r.quote.price) ||
      !Number.isFinite(Date.parse(r.quote.at)) ||
      (r.quote.change !== null && !Number.isFinite(r.quote.change)))
  )
    throw new Error()
  if (
    r.annual &&
    (!/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[\d-]+-index\.htm$/.test(
      r.annual.url,
    ) ||
      !Array.isArray(r.annual.rows) ||
      r.annual.rows.some(
        (row) => !Number.isSafeInteger(row.value) || typeof row.label !== 'string',
      ))
  )
    throw new Error()
  return r
}
function Daily({
  items,
  fx,
  now,
  onScrubLine,
  onScrubCandle,
}: {
  items: Point[]
  fx: boolean
  now: number
  onScrubLine: (point: ScrubPoint | null) => void
  onScrubCandle: (item: CandleItem | null) => void
}) {
  const c = useColors()
  const [mode, setMode] = useState<'Line' | 'Candles'>('Line')
  if (items.length < 2) return null
  const closes = items.map((p) => p.close)
  const change = dailyChange(items, now)
  const canSwitch = !fx && items.every((p) => p.open && p.high && p.low)
  const candles = canSwitch && mode === 'Candles'
  const high = candles ? Math.max(...items.map((p) => p.high ?? p.close)) : Math.max(...closes)
  const low = candles ? Math.min(...items.map((p) => p.low ?? p.close)) : Math.min(...closes)
  const dates = items.map((p) => p.date)
  const xTicks = axisDates(dates)
  const labels = dates.map(formatShortDate)
  const series = fx ? 'Daily averages' : candles ? 'Daily candles' : 'Daily closes'
  const candleItems: CandleItem[] = candles
    ? items.map((p) => ({
        date: p.date,
        open: p.open ?? p.close,
        high: p.high ?? p.close,
        low: p.low ?? p.close,
        close: p.close,
      }))
    : []
  return (
    <View style={{ gap: 10 }}>
      {canSwitch ? (
        <View style={{ paddingHorizontal: 16 }}>
          <View
            style={{
              flexDirection: 'row',
              alignSelf: 'flex-start',
              backgroundColor: c.bg,
              borderColor: c.line,
              borderWidth: 1,
              borderRadius: 12,
              padding: 3,
              gap: 4,
            }}
          >
            {(['Line', 'Candles'] as const).map((label) => {
              const active = label === mode
              return (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  hitSlop={4}
                  onPress={() => {
                    onScrubLine(null)
                    onScrubCandle(null)
                    setMode(label)
                  }}
                  style={{
                    minHeight: 34,
                    paddingHorizontal: 14,
                    borderRadius: 9,
                    justifyContent: 'center',
                    alignItems: 'center',
                    backgroundColor: active ? c.panel : 'transparent',
                    borderWidth: active ? 1 : 0,
                    borderColor: active ? c.line : 'transparent',
                  }}
                >
                  <Text style={[s.small, { fontWeight: '600', color: active ? c.ink : c.muted }]}>
                    {label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      ) : null}
      <View
        accessible
        accessibilityLabel={`${series}, range ${formatChartValue(low, fx)} to ${formatChartValue(high, fx)}`}
      >
        {candles ? (
          <CandleChart items={candleItems} xTicks={xTicks} onScrub={onScrubCandle} />
        ) : (
          <PriceChart
            values={closes}
            change={change}
            labels={labels}
            xTicks={xTicks}
            onScrub={onScrubLine}
          />
        )}
      </View>
      <View
        style={{
          gap: 5,
          paddingHorizontal: 16,
          paddingTop: 12,
          paddingBottom: 14,
          borderTopWidth: 1,
          borderColor: c.line,
        }}
      >
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text style={[s.small, { color: c.muted }]}>
            {formatShortDate(items[0].date)} – {formatShortDate(items[items.length - 1].date)}
          </Text>
          <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
            {formatChartValue(low, fx)} – {formatChartValue(high, fx)}
          </Text>
        </View>
        <Text style={[s.small, { color: c.muted }]}>
          {fx ? 'Bank of Canada' : 'Alpha Vantage'} · {series}
          {change === null ? (
            ' · Stale'
          ) : !candles ? (
            <Text>
              {' '}
              · <Text style={{ color: changeColor(change, c) }}>{changeText(change)}</Text> last day
            </Text>
          ) : null}
        </Text>
      </View>
    </View>
  )
}
function Instrument({
  symbol,
  section,
  username,
  now,
  back,
}: {
  symbol: string
  section: Market
  username: string
  now: number
  back: () => void
}) {
  const c = useColors()
  const [attempt, retry] = useState(0)
  const [scrubLine, setScrubLine] = useState<ScrubPoint | null>(null)
  const [scrubCandle, setScrubCandle] = useState<CandleItem | null>(null)
  const [activeEvent, setActiveEvent] = useState<Filing | null>(null)
  const [events, setEvents] = useState<SecurityEvents | null>(null)
  const [eventsLoading, setEventsLoading] = useState(section === 'USD')
  const { data, loading, note } = usePreview(`research/${symbol}`, parseResult, attempt)
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt triggers reload
  useEffect(() => {
    if (section !== 'USD') {
      setEvents(null)
      setEventsLoading(false)
      return
    }
    const controller = new AbortController()
    let active = true
    const timer = setTimeout(() => controller.abort(), 20000)
    setEventsLoading(true)
    loadSecurityEvents(apiOrigin(), symbol, controller.signal)
      .then((res) => {
        if (active) setEvents(res)
      })
      .catch(() => {
        if (active) setEvents(null)
      })
      .finally(() => {
        clearTimeout(timer)
        if (active) setEventsLoading(false)
      })
    return () => {
      active = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [section, symbol, attempt])
  const details = data?.symbol === symbol ? data : null
  const last = details?.history.at(-1)
  const quote = details?.quote
  const facts = details?.annual
  const fx = section === 'FX'
  const title = (catalog[section] as Record<string, string>)[symbol]
  const [linkError, warn] = useState(false)
  function open(url: string) {
    void WebBrowser.openBrowserAsync(url).catch(() => warn(true))
  }
  const latestDailyChange = details?.history ? dailyChange(details.history, now) : null
  const heroPrice = scrubCandle?.close ?? scrubLine?.value ?? quote?.price ?? last?.close
  const heroChange = scrubCandle
    ? ((scrubCandle.close - scrubCandle.open) / scrubCandle.open) * 100
    : scrubLine
      ? scrubLine.delta
      : quote
        ? marketStale(quote.at, now)
          ? null
          : quote.change
        : latestDailyChange
  if (activeEvent) {
    return (
      <EventDetail
        key={activeEvent.id}
        eventId={activeEvent.id}
        username={username}
        initial={activeEvent}
        back={() => setActiveEvent(null)}
        onSelectEvent={setActiveEvent}
      />
    )
  }
  return (
    <Screen back={back}>
      <View style={{ gap: 5 }}>
        <Text style={[s.small, { color: c.muted }]}>
          {fx ? 'Foreign exchange' : `${symbol.replace('.TRT', '')} · ${section}`}
        </Text>
        <Text style={[s.title, { color: c.ink }]}>{title}</Text>
      </View>
      {loading ? (
        <ActivityIndicator color={c.accent} />
      ) : (
        <Link label="Refresh" onPress={() => retry((n) => n + 1)} />
      )}
      {note ? <Notice message={note} /> : null}
      {details ? (
        <View
          style={{
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 18,
            overflow: 'hidden',
          }}
        >
          <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, gap: 6 }}>
            {heroPrice !== undefined ? (
              <Text style={[s.title, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                {heroPrice.toLocaleString('en-US', {
                  minimumFractionDigits: fx ? 4 : 2,
                  maximumFractionDigits: fx ? 6 : 2,
                })}{' '}
                {details.currency}
              </Text>
            ) : null}
            {scrubCandle ? (
              <Text
                style={[
                  s.small,
                  {
                    color: changeColor(scrubCandle.close - scrubCandle.open, c),
                    fontWeight: '600',
                    fontVariant: ['tabular-nums'],
                  },
                ]}
              >
                O {formatChartValue(scrubCandle.open, fx)} · H{' '}
                {formatChartValue(scrubCandle.high, fx)} · L {formatChartValue(scrubCandle.low, fx)}{' '}
                · C {formatChartValue(scrubCandle.close, fx)}
              </Text>
            ) : (
              <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
                <ChangeBadge
                  change={heroChange}
                  stale={!scrubLine && !!quote && marketStale(quote.at, now)}
                  size="lg"
                />
                <Text style={[s.small, { color: c.muted }]}>
                  {scrubLine
                    ? 'vs. period start'
                    : quote
                      ? `Finnhub · ${new Date(quote.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
                      : last
                        ? `${fx ? 'Daily average' : 'Close'} · ${formatShortDate(last.date)}`
                        : ''}
                </Text>
              </View>
            )}
          </View>
          {details.history.length >= 2 ? (
            <Daily
              items={details.history}
              fx={fx}
              now={now}
              onScrubLine={setScrubLine}
              onScrubCandle={setScrubCandle}
            />
          ) : (
            <Text style={[s.small, { color: c.muted, paddingHorizontal: 16, paddingBottom: 16 }]}>
              {details.disputed
                ? 'Chart withheld because sources disagree.'
                : 'History unavailable. Free provider limits may apply.'}
            </Text>
          )}
        </View>
      ) : null}
      {section === 'USD' ? (
        <View style={{ gap: 12 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[s.label, { fontSize: 19, color: c.ink }]}>Recent events</Text>
            {events ? <Text style={[s.small, { color: c.muted }]}>{events.source}</Text> : null}
          </View>
          {eventsLoading && !events ? (
            <ActivityIndicator color={c.accent} />
          ) : events && events.items.length > 0 ? (
            events.items.slice(0, 6).map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityHint="Opens the market event page"
                onPress={() => setActiveEvent(item)}
                style={({ pressed }) => ({
                  backgroundColor: c.panel,
                  borderColor: c.line,
                  borderWidth: 1,
                  borderRadius: 14,
                  padding: 14,
                  gap: 5,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <Text style={[s.small, { color: c.accent, fontWeight: '600' }]}>
                    Form {item.form} · {importanceLabel(item.importance)}
                  </Text>
                  <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                    {formatShortDate(item.filedAt)}
                  </Text>
                </View>
                <View style={[s.row, { justifyContent: 'space-between' }]}>
                  <Text style={[s.label, { color: c.ink, fontSize: 16, flex: 1 }]}>
                    {item.title}
                  </Text>
                  <ChevronRight size={16} color={c.muted} />
                </View>
              </Pressable>
            ))
          ) : (
            <Text style={[s.small, { color: c.muted }]}>
              No recent SEC events in the last 120 days.
            </Text>
          )}
        </View>
      ) : null}
      {section === 'USD' && details ? (
        <View style={{ gap: 14 }}>
          <Text style={[s.label, { fontSize: 19, color: c.ink }]}>Annual financials</Text>
          {facts ? (
            <>
              <Text style={[s.small, { color: c.muted }]}>
                SEC · {facts.form} · USD · Year ended {facts.end}
              </Text>
              {facts.rows.map((row) => (
                <View
                  style={[
                    s.row,
                    {
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      paddingTop: 12,
                      borderTopWidth: 1,
                      borderColor: c.line,
                    },
                  ]}
                  key={row.label}
                >
                  <Text style={[s.small, { color: c.muted }]}>{row.label}</Text>
                  <Text style={[s.label, { color: c.ink }]}>
                    {row.value.toLocaleString('en-US')}
                  </Text>
                </View>
              ))}
              <Link label={`View SEC filing · ${facts.filed} ↗`} onPress={() => open(facts.url)} />
            </>
          ) : (
            <Text style={[s.small, { color: c.muted }]}>Annual SEC facts unavailable</Text>
          )}
        </View>
      ) : null}
      {section === 'CAD' ? (
        <Link
          label="Search filings on SEDAR+ ↗"
          onPress={() => open('https://www.sedarplus.ca/')}
        />
      ) : null}
      {linkError ? <Notice message="Couldn’t open the source." /> : null}
      <Discussion key={symbol} topic={stockTopic(symbol)} username={username} />
    </Screen>
  )
}
type MarketProps = {
  username: string
  followed: string[]
  save: (pins: string[]) => Promise<void>
  frame: (body: ReactNode, loading: boolean) => ReactNode
  attempt: number
  now: number
  showTrend: boolean
}

function EditMarketPins({
  market,
  followed,
  save,
  close,
}: Pick<MarketProps, 'followed' | 'save'> & { market: Market; close: () => void }) {
  const c = useColors()
  const [draft, edit] = useState(followed)
  const [busy, pending] = useState(false)
  const [failed, fail] = useState(false)
  const [query, search] = useState('')
  const items = marketRows(market, query, [])
  async function submit() {
    if (busy) return
    pending(true)
    fail(false)
    try {
      await save(draft)
      close()
    } catch {
      fail(true)
      pending(false)
    }
  }
  return (
    <Screen
      close={busy ? undefined : close}
      action={
        <>
          <Button label="Save changes" onPress={() => void submit()} busy={busy} />
          {failed ? (
            <Notice message="Couldn’t save pins. Check your connection and try again." />
          ) : null}
        </>
      }
    >
      <Heading
        title="Edit market pins"
        note={`${draft.length} of ${maxSymbols} pinned across all markets. Pins appear first in each list.`}
      />
      <Field
        label={marketNames[market]}
        placeholder="Search by name or symbol"
        value={query}
        onChangeText={search}
        clearButtonMode="while-editing"
      />
      <View>
        {items.map(([symbol, name]) => {
          const selected = draft.includes(symbol)
          const disabled = busy || (!selected && draft.length >= maxSymbols)
          return (
            <Pressable
              key={symbol}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected, disabled }}
              onPress={() => edit((prev) => toggle(prev, symbol))}
              disabled={disabled}
              style={[
                s.row,
                {
                  minHeight: 62,
                  opacity: disabled ? 0.5 : 1,
                  borderTopWidth: 1,
                  borderColor: c.line,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[s.label, { color: c.ink }]}>{symbol.replace('.TRT', '')}</Text>
                <Text style={[s.small, { color: c.muted }]}>{name}</Text>
              </View>
              <Checkmark selected={selected} />
            </Pressable>
          )
        })}
        {!items.length ? <Text style={[s.body, { color: c.muted }]}>No results</Text> : null}
      </View>
    </Screen>
  )
}

export function Markets({ frame, username, followed, save, attempt, now, showTrend }: MarketProps) {
  const c = useColors()
  const [market, pick] = useState<Market>('USD')
  const [selected, select] = useState('')
  const [settings, configure] = useState(false)
  const [editing, edit] = useState(false)
  const [query, search] = useState('')
  const [onlyPins, filter] = useState(false)
  const { data, loading: pending, note } = usePreview(`markets/${market}`, parseList, attempt)
  const overview = useMarketSummary(settings && market === 'USD' && !selected && !editing)
  const prices = data?.market === market ? data.prices : undefined
  const loading = pending || (!prices && !note)
  const count = marketRows(market, '', followed, true).length
  const fx = market === 'FX'
  const usd = market === 'USD'

  function choose(next: Market, pinned = false) {
    pick(next)
    filter(pinned)
    search('')
    configure(false)
  }

  if (selected === 'filings')
    return (
      <StockHome
        username={username}
        followed={followed}
        back={() => select('')}
        onOpenStock={(symbol) => {
          pick('USD')
          select(symbol)
        }}
      />
    )
  if (selected)
    return (
      <Instrument
        symbol={selected}
        section={market}
        username={username}
        now={now}
        back={() => select('')}
      />
    )
  if (editing)
    return (
      <EditMarketPins
        market={market}
        followed={followed}
        save={async (pins) => {
          await save(pins)
          choose(market)
        }}
        close={() => edit(false)}
      />
    )
  if (settings)
    return (
      <Screen back={() => configure(false)}>
        <Heading title="Market settings" />
        <View>
          {(['USD', 'CAD', 'FX'] as const).map((key) => (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ checked: key === market }}
              onPress={() => choose(key)}
              style={[s.row, { minHeight: 60, borderTopWidth: 1, borderColor: c.line }]}
            >
              <Text style={[s.label, { color: key === market ? c.accent : c.ink, minWidth: 48 }]}>
                {key}
              </Text>
              <Text style={[s.body, { color: c.ink, flex: 1 }]}>{marketNames[key]}</Text>
              <Checkmark selected={key === market} />
            </Pressable>
          ))}
        </View>
        <View>
          <Text style={[s.eyebrow, { color: c.muted }]}>{marketNames[market].toUpperCase()}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => edit(true)}
            style={[s.row, { minHeight: 56 }]}
          >
            <Star size={18} color={c.accent} />
            <Text style={[s.label, { color: c.ink, flex: 1 }]}>Edit pins</Text>
            <Text style={[s.small, { color: c.muted }]}>{count} pinned</Text>
            <ChevronRight size={16} color={c.muted} />
          </Pressable>
          {count > 0 ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: onlyPins }}
              onPress={() => choose(market, !onlyPins)}
              style={[s.row, { minHeight: 56, borderTopWidth: 1, borderColor: c.line }]}
            >
              <Text style={[s.label, { color: c.ink, flex: 1 }]}>Show pinned only</Text>
              <Checkmark selected={onlyPins} />
            </Pressable>
          ) : null}
          {usd ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => select('filings')}
              style={[s.row, { minHeight: 56, borderTopWidth: 1, borderColor: c.line }]}
            >
              <Text style={[s.label, { color: c.ink, flex: 1 }]}>Browse market events</Text>
              <ChevronRight size={16} color={c.muted} />
            </Pressable>
          ) : null}
        </View>
        {usd ? <MarketSummary {...overview} /> : null}
      </Screen>
    )
  const items = marketRows(market, query, followed, onlyPins)
  const missing = items.filter(([symbol]) => !prices?.has(symbol)).length
  const dates = items.flatMap(([symbol]) => prices?.get(symbol)?.at ?? []).sort()
  const oldest = dates[0]
  const dateLabel = usd ? oldest && when(oldest) : oldest
  const period = usd ? 'Session trend' : 'Daily trend'
  const description = usd ? 'Change vs. previous close' : fx ? 'Daily average' : 'Daily close'
  const unit = fx ? 'pair' : 'stock'
  return frame(
    <>
      <Field
        label={fx ? 'Explore FX' : 'Explore stocks'}
        placeholder="Search by name or symbol"
        value={query}
        onChangeText={search}
        clearButtonMode="while-editing"
      />
      <View style={{ gap: 4 }}>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text
            accessibilityRole="header"
            style={{ fontSize: 21, letterSpacing: -0.45, fontWeight: '600', color: c.ink }}
          >
            {items.length}
            {onlyPins ? ' pinned' : ''} {unit}
            {items.length === 1 ? '' : 's'}
          </Text>
          <Pressable
            accessibilityLabel="Market settings"
            accessibilityRole="button"
            accessibilityHint="Switch markets, edit pins and find filings"
            onPress={() => configure(true)}
            style={({ pressed }) => [
              s.row,
              {
                minHeight: 44,
                paddingHorizontal: 13,
                borderRadius: 13,
                gap: 9,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.panel,
                opacity: pressed ? 0.65 : 1,
              },
            ]}
          >
            <Text style={[s.label, { color: c.ink }]}>{market}</Text>
            <SlidersHorizontal size={17} color={c.accent} />
          </Pressable>
        </View>
        <Text style={[s.small, { color: c.muted }]}>
          {showTrend ? `${period} · ` : ''}
          {description}
        </Text>
        <Text style={[s.small, { color: c.muted }]}>
          {sources[market]}
          {dateLabel ? ` · ${usd ? 'Oldest quote ' : ''}${dateLabel}` : ''}
        </Text>
      </View>
      {note ? (
        <Notice message={note} />
      ) : !loading && missing ? (
        <Text style={[s.small, { color: c.muted }]}>
          {missing} {missing === 1 ? 'price' : 'prices'} unavailable. Refresh to try again.
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          rowGap: 10,
        }}
      >
        {items.map(([symbol, name]) => {
          const q = prices?.get(symbol)
          const stale = q && marketStale(q.at, now)
          return (
            <PriceCard
              key={symbol}
              symbol={symbol.replace('.TRT', '')}
              name={name}
              hint="Opens market details"
              price={q && (fx ? q.price.toFixed(4) : priceText(q.price))}
              change={q?.change}
              stale={stale}
              pinned={followed.includes(symbol)}
              loading={loading}
              showTrend={showTrend}
              trend={q?.trend}
              open={() => select(symbol)}
            />
          )
        })}
        {!items.length ? (
          <Text style={[s.body, { color: c.muted }]}>
            {fx ? 'No matching pairs.' : 'No matching stocks.'}
          </Text>
        ) : null}
      </View>
    </>,
    loading,
  )
}
