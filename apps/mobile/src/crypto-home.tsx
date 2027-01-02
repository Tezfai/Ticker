import ChartCandlestick from 'lucide-react-native/icons/chart-candlestick'
import ChartPie from 'lucide-react-native/icons/chart-pie'
import Coins from 'lucide-react-native/icons/coins'
import CompareIcon from 'lucide-react-native/icons/git-compare-arrows'
import House from 'lucide-react-native/icons/house'
import RefreshCw from 'lucide-react-native/icons/refresh-cw'
import Search from 'lucide-react-native/icons/search'
import Sparkles from 'lucide-react-native/icons/sparkles'
import Star from 'lucide-react-native/icons/star'
import UserRound from 'lucide-react-native/icons/user-round'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, useWindowDimensions, View } from 'react-native'
import { AlertBellButton, AlertCenter, AlertSection, useAlerts } from './alerts-ui'
import { AnalystHub, AnalystPanel } from './analyst-ui'
import { type Channel, type Entry, isStory, mentions, needsFilings } from './briefing'
import { Briefing, StoryDetail, useReadingList } from './briefing-ui'
import { CalendarPage, ComingUp, useCalendar, useOwnDates } from './calendar-ui'
import { Compare } from './compare-ui'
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
import { Discovery, type Finder } from './discovery-ui'
import { Discussion } from './discussion'
import { EventDetail } from './event-ui'
import type { Filing } from './feed'
import { HistoryPage } from './history-ui'
import { kindOf } from './holdings'
import { useFilings } from './home-ui'
import {
  type Market,
  type MarketOrder,
  type MarketPrice,
  marketRows,
  orderInstruments,
  parseList,
} from './market'
import { parseNews, type Story } from './news'
import { Portfolio, usePortfolio } from './portfolio-ui'
import { PriceCard } from './price-row'
import { isLabPage, type LabPage, LabPanel, LabScreen, useLab } from './quant-ui'
import { EditMarketPins, Instrument, Markets } from './research-ui'
import { RiskPage } from './risk-ui'
import { SortControl } from './sort-control'
import { ThesisSection, useTheses } from './theses-ui'
import { Field, Link, Notice, Screen, s, useColors } from './ui'
import { type Shelf, Watchlist } from './watchlist-ui'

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

const tabs = { Home: House, Coins, Search, Markets: ChartCandlestick, Portfolio: ChartPie }
type Tab = keyof typeof tabs
type Page =
  | { kind: 'coin' | 'compare'; id: Asset }
  | { kind: 'market'; section: Market; symbol: string }
  | { kind: 'story'; story: Story }
  | { kind: 'event'; eventId: string; filing?: Filing }
  | { kind: 'edit'; section: Market }
  | { kind: 'alerts' }
  | { kind: 'analyst' }
  | { kind: 'risk' }
  | { kind: 'history' }
  | { kind: 'calendar' }
  | LabPage

function Navigation({ current, go }: { current: Tab; go: (tab: Tab) => void }) {
  const c = useColors()
  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line, backgroundColor: c.bg }}>
      <View
        style={[
          s.row,
          { alignSelf: 'center', width: '100%', maxWidth: 520, gap: 0, paddingVertical: 4 },
        ]}
      >
        {(Object.keys(tabs) as Tab[]).map((tab) => {
          const Icon = tabs[tab]
          const active = current === tab
          const color = active ? c.accent : c.muted
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => go(tab)}
              style={({ pressed }) => ({
                flex: 1,
                minHeight: 57,
                justifyContent: 'center',
                alignItems: 'center',
                gap: 5,
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Icon size={21} strokeWidth={active ? 2.3 : 1.8} color={color} />
              <Text
                maxFontSizeMultiplier={1.23}
                style={{ color, fontWeight: active ? '700' : '500', fontSize: 11.5 }}
              >
                {tab}
              </Text>
            </Pressable>
          )
        })}
      </View>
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
  const [tab, setTab] = useState<Tab>('Home')
  const scrollPosition = useRef(0)
  function switchTab(next: Tab) {
    if (next === tab) return
    scrollPosition.current = 0
    setTab(next)
  }
  const [pages, navigate] = useState<Page[]>([])
  const [query, search] = useState('')
  const [term, find] = useState('')
  const [side, setSide] = useState<'Gainers' | 'Losers'>()
  const [finder, setFinder] = useState<Finder>('search')
  const [order, sort] = useState<MarketOrder>('default')
  const [shelf, chooseShelf] = useState<Shelf>('Coins')
  const [compact, setCompact] = useState(false)
  const [channel, setChannel] = useState<Channel>('Latest')
  const [shown, show] = useState(10)
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const library = useReadingList(userId)
  const theses = useTheses(userId)
  const alerts = useAlerts(userId)
  const hasActiveFilingAlert = alerts.rules.some((r) => r.enabled && r.kind === 'sec_filing')
  const hasActiveUsdAlert = alerts.rules.some(
    (r) => r.enabled && r.assetKind === 'USD' && r.kind !== 'sec_filing',
  )
  const hasActiveCadAlert = alerts.rules.some((r) => r.enabled && r.assetKind === 'CAD')
  const hasActiveFxAlert = alerts.rules.some((r) => r.enabled && r.assetKind === 'FX')
  const filings = useFilings(
    attempt,
    (tab === 'Home' && needsFilings(channel, followed)) || hasActiveFilingAlert,
  )
  const wantsQuotes =
    tab === 'Home' && shelf !== 'Coins' && marketRows(shelf, '', followed, true).length > 0
  const quotes = usePreview(`markets/${shelf}`, parseList, attempt, wantsQuotes)
  const usdAlerts = usePreview(
    'markets/USD',
    parseList,
    attempt,
    hasActiveUsdAlert && (!wantsQuotes || shelf !== 'USD'),
  )
  const cadAlerts = usePreview(
    'markets/CAD',
    parseList,
    attempt,
    hasActiveCadAlert && (!wantsQuotes || shelf !== 'CAD'),
  )
  const fxAlerts = usePreview(
    'markets/FX',
    parseList,
    attempt,
    hasActiveFxAlert && (!wantsQuotes || shelf !== 'FX'),
  )
  const prices = useMemo(() => new Map((crypto.data ?? []).map((q) => [q.id, q])), [crypto.data])
  const alertMarketPrices = useMemo(() => {
    const map: Partial<Record<Market, Map<string, MarketPrice>>> = {}
    if (quotes.data) map[quotes.data.market] = quotes.data.prices
    if (usdAlerts.data) map.USD = usdAlerts.data.prices
    if (cadAlerts.data) map.CAD = cadAlerts.data.prices
    if (fxAlerts.data) map.FX = fxAlerts.data.prices
    return map
  }, [quotes.data, usdAlerts.data, cadAlerts.data, fxAlerts.data])
  const evaluateAlertsNow = alerts.evaluate
  useEffect(() => {
    if (!alerts.loaded) return
    void evaluateAlertsNow(
      {
        coinPrices: prices,
        marketPrices: alertMarketPrices,
        filings: filings.feed?.items,
      },
      now,
    )
  }, [alerts.loaded, evaluateAlertsNow, prices, alertMarketPrices, filings.feed, now])
  const pinned = Array.from(new Set(pins.filter((id): id is Asset => Object.hasOwn(assets, id))))
  const page = pages.at(-1)
  const labPage = isLabPage(page) ? page : undefined
  const labShown = page ? !!labPage : tab === 'Search' && finder === 'quant'
  const portfolio = usePortfolio(
    userId,
    prices,
    now,
    attempt,
    page ? page.kind === 'risk' || page.kind === 'history' : tab === 'Portfolio',
    page ? page.kind === 'calendar' : tab === 'Home',
  )
  const calendar = useCalendar(
    attempt,
    page ? page.kind === 'calendar' : tab === 'Home' || tab === 'Portfolio',
  )
  const own = useOwnDates(
    theses.items,
    now,
    attempt,
    page ? page.kind === 'calendar' : tab === 'Home',
  )
  const heldStocks = useMemo(
    () => portfolio.held.filter((id) => ['USD', 'CAD'].includes(kindOf(id) ?? '')),
    [portfolio.held],
  )
  const myStocks = useMemo(
    () => [
      ...new Set([
        ...heldStocks,
        ...followed.filter((id) => ['USD', 'CAD'].includes(kindOf(id) ?? '')),
      ]),
    ],
    [heldStocks, followed],
  )
  const lab = useLab(userId, attempt, labShown, labPage)
  function push(next: Page) {
    warn('')
    navigate((prev) => [...prev, next])
  }
  function back() {
    warn('')
    navigate((prev) => prev.slice(0, -1))
  }
  const openCoin = (id: Asset) => push({ kind: 'coin', id })
  const openMarket = (section: Market, symbol: string) => push({ kind: 'market', section, symbol })
  const openStory = (story: Story) => push({ kind: 'story', story })
  const openItem = (item: Entry) =>
    isStory(item) ? openStory(item) : push({ kind: 'event', eventId: item.id, filing: item })
  const openAlerts = () => push({ kind: 'alerts' })
  const openAnalyst = () => push({ kind: 'analyst' })
  const save = (next: string[]) => onPins(next, 'symbols')
  async function pin(asset: Asset) {
    if (busy) return
    setBusy(true)
    warn('')
    try {
      await onPins(
        pinned.includes(asset) ? pinned.filter((id) => id !== asset) : [...pinned, asset],
      )
    } catch {
      warn('Couldn’t save pins. Try again.')
    } finally {
      setBusy(false)
    }
  }
  if (labPage)
    return <LabScreen page={labPage} lab={lab} back={back} open={push} refresh={refresh} />
  if (page?.kind === 'risk')
    return (
      <RiskPage
        book={portfolio}
        attempt={attempt}
        back={back}
        refresh={refresh}
        openEvent={(eventId) => push({ kind: 'event', eventId })}
      />
    )
  if (page?.kind === 'history') return <HistoryPage book={portfolio} back={back} />
  if (page?.kind === 'calendar')
    return (
      <CalendarPage
        calendar={calendar}
        own={own}
        mine={myStocks}
        now={now}
        back={back}
        refresh={refresh}
        openStock={(symbol) => openMarket(symbol.endsWith('.TRT') ? 'CAD' : 'USD', symbol)}
        openOwn={(target) => {
          if (target.kind === 'run') push({ kind: 'flex-follow', id: target.id })
          else if (target.kind === 'paper') push({ kind: 'paper' })
          else if (target.asset === 'coin') openCoin(target.id as Asset)
          else openMarket(target.asset, target.id)
        }}
      />
    )
  if (page?.kind === 'analyst') return <AnalystHub pins={pinned} followed={followed} back={back} />
  if (page?.kind === 'alerts')
    return (
      <AlertCenter
        alerts={alerts}
        coinPrices={prices}
        marketPrices={alertMarketPrices}
        now={now}
        refreshing={crypto.loading || filings.loading || usdAlerts.loading}
        onRefresh={refresh}
        back={back}
        onOpenCoin={openCoin}
        onOpenMarket={openMarket}
        onOpenEvent={(eventId) => push({ kind: 'event', eventId })}
      />
    )
  if (page?.kind === 'market')
    return (
      <Instrument
        key={page.symbol}
        section={page.section}
        symbol={page.symbol}
        username={username}
        now={now}
        followed={followed}
        save={save}
        theses={theses}
        alerts={alerts}
        onOpenAlerts={openAlerts}
        back={back}
      />
    )
  if (page?.kind === 'edit')
    return <EditMarketPins market={page.section} followed={followed} save={save} close={back} />
  if (page?.kind === 'event')
    return (
      <EventDetail
        key={page.eventId}
        eventId={page.eventId}
        username={username}
        initial={page.filing}
        back={back}
        onSelectEvent={(filing) =>
          navigate((prev) => [...prev.slice(0, -1), { kind: 'event', eventId: filing.id, filing }])
        }
        onOpenStock={(symbol) => openMarket('USD', symbol)}
      />
    )
  if (page?.kind === 'story')
    return (
      <StoryDetail
        key={page.story.id}
        story={page.story}
        library={library}
        back={back}
        username={username}
      />
    )
  if (page?.kind === 'compare')
    return (
      <Compare
        key={page.id}
        initial={page.id}
        prices={prices}
        now={now}
        back={back}
        open={(id) => navigate((prev) => [...prev.slice(0, -2), { kind: 'coin', id }])}
      />
    )
  if (page?.kind === 'coin') {
    const asset = page.id
    const selected = prices.get(asset)
    const active = pinned.includes(asset)
    const related = news.data?.items
      .filter((story) => mentions(story.title).includes(asset))
      .slice(0, 2)
    return (
      <Screen key={asset} back={back} backDisabled={busy}>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text style={[s.title, { color: c.ink }]}>{assets[asset].symbol}</Text>
          <View style={[s.row, { gap: 16, flexWrap: 'wrap' }]}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => push({ kind: 'compare', id: asset })}
              style={[s.row, { minHeight: 44, gap: 5 }]}
            >
              <CompareIcon color={c.accent} size={18} />
              <Text style={[s.label, { color: c.accent }]}>Compare</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => void pin(asset)}
              disabled={busy}
              style={[s.row, { minHeight: 44, gap: 5 }]}
            >
              <Star size={18} color={c.accent} fill={active ? c.accent : 'transparent'} />
              <Text style={[s.label, { color: c.accent }]}>
                {busy ? 'Saving…' : active ? 'Pinned' : 'Pin'}
              </Text>
            </Pressable>
          </View>
        </View>
        {error ? <Notice message={error} /> : null}
        {selected ? (
          <Detail quote={selected} now={now} />
        ) : crypto.loading ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Text style={[s.body, { color: c.muted }]}>{assets[asset].name} · Price unavailable</Text>
        )}
        {crypto.note ? <Notice message={crypto.note} /> : null}
        <Attribution />
        {related?.length ? (
          <View style={{ gap: 4 }}>
            <Text accessibilityRole="header" style={[heading, { color: c.ink }]}>
              In the news
            </Text>
            {related.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => openStory(item)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityHint="Open story and discussion"
                style={{ gap: 4, paddingVertical: 9 }}
              >
                <Text style={[s.small, { color: c.muted }]}>
                  {item.source} · {when(item.publishedAt)}
                </Text>
                <Text style={[s.label, { color: c.ink, lineHeight: 21 }]}>{item.title}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <AnalystPanel assetId={asset} label={assets[asset].symbol} />
        <AlertSection
          assetKind="coin"
          assetId={asset}
          symbol={assets[asset].symbol}
          currency="USD"
          currentPrice={selected?.price ?? null}
          stale={!selected || stalePrice(selected, now)}
          alerts={alerts}
          onOpenCenter={openAlerts}
        />
        <ThesisSection
          assetKind="coin"
          assetId={asset}
          symbol={assets[asset].symbol}
          currency="USD"
          currentPrice={selected?.price ?? null}
          quoteAt={selected?.updatedAt ?? null}
          source="CoinGecko"
          stale={!selected || stalePrice(selected, now)}
          now={now}
          theses={theses}
        />
        <Discussion key={asset} topic={`coin:${asset}`} username={username} />
      </Screen>
    )
  }
  const frame = (body: ReactNode, loading: boolean) => (
    <Screen
      key={tab}
      footer={<Navigation current={tab} go={switchTab} />}
      scrollPosition={tab === 'Portfolio' ? undefined : scrollPosition}
      onRefresh={refresh}
      refreshing={loading}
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
            accessibilityLabel="Ticker AI research"
            accessibilityRole="button"
            onPress={openAnalyst}
            style={[s.icon, { borderColor: c.accent }]}
          >
            <Sparkles size={18} color={c.accent} />
          </Pressable>
          <AlertBellButton unreadCount={alerts.unreadCount} onPress={openAlerts} />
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
      {body}
    </Screen>
  )
  if (tab === 'Markets')
    return (
      <Markets
        frame={frame}
        username={username}
        followed={followed}
        save={save}
        attempt={attempt}
        now={now}
        showTrend={showTrend}
        theses={theses}
        alerts={alerts}
        onOpenAlerts={openAlerts}
      />
    )
  if (tab === 'Portfolio')
    return frame(
      <Portfolio
        book={portfolio}
        pins={[...pinned.slice(0, 3), ...followed.filter((id) => kindOf(id)).slice(0, 3)]}
        open={(id) => {
          const kind = kindOf(id)
          if (kind === 'coin') openCoin(id as Asset)
          else if (kind) openMarket(kind, id)
        }}
        openRisk={() => push({ kind: 'risk' })}
        openHistory={() => push({ kind: 'history' })}
        comingUp={
          <ComingUp
            calendar={calendar}
            mine={heldStocks}
            now={now}
            count={3}
            onlyMine
            open={() => push({ kind: 'calendar' })}
          />
        }
      />,
      crypto.loading || portfolio.loading,
    )
  if (tab === 'Search')
    return (
      <Discovery
        prices={prices}
        now={now}
        pins={pinned}
        followed={followed}
        stories={news.data?.items ?? []}
        openCoin={openCoin}
        openMarket={openMarket}
        openStory={openStory}
        frame={frame}
        loading={finder === 'quant' ? lab.research.loading : crypto.loading || news.loading}
        query={term}
        onQueryChange={find}
        side={side}
        onSideChange={setSide}
        mode={finder}
        onModeChange={setFinder}
        lab={<LabPanel lab={lab} open={push} />}
      />
    )
  if (tab === 'Home')
    return frame(
      <>
        <Watchlist
          shelf={shelf}
          choose={chooseShelf}
          compact={compact}
          toggle={() => setCompact(!compact)}
          manage={() => (shelf === 'Coins' ? manage() : push({ kind: 'edit', section: shelf }))}
          pins={pinned}
          followed={followed}
          prices={prices}
          quotes={quotes.data}
          now={now}
          note={shelf === 'Coins' ? crypto.note : quotes.note}
          loading={shelf === 'Coins' ? crypto.loading : quotes.loading}
          openCoin={openCoin}
          openMarket={openMarket}
          explore={() => {
            find('')
            setSide(undefined)
            setFinder('search')
            switchTab('Search')
          }}
        />
        <ComingUp
          calendar={calendar}
          own={own}
          mine={myStocks}
          now={now}
          count={3}
          open={() => push({ kind: 'calendar' })}
        />
        <Briefing
          channel={channel}
          choose={(next) => {
            setChannel(next)
            show(10)
          }}
          shown={shown}
          more={() => show((n) => n + 10)}
          news={news}
          filings={filings}
          pins={pinned}
          followed={followed}
          library={library}
          open={openItem}
          retry={refresh}
        />
      </>,
      crypto.loading || news.loading || quotes.loading || filings.loading,
    )
  const list = orderInstruments(
    coinSearch(query),
    order,
    (id) => assets[id].symbol,
    (id) => {
      const q = prices.get(id)
      return q && !stalePrice(q, now) ? q.change24h : null
    },
  )
  const oldest = oldestQuoteAt(list, prices)
  return frame(
    <>
      <Field
        label="Explore coins"
        placeholder="Search by name or symbol"
        value={query}
        onChangeText={search}
        clearButtonMode="while-editing"
      />
      <View style={{ gap: 6 }}>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text accessibilityRole="header" style={[heading, { color: c.ink }]}>
            {list.length} {list.length === 1 ? 'coin' : 'coins'}
          </Text>
          <Link label="Manage pins" onPress={manage} />
        </View>
        <Text style={[s.small, { color: c.muted }]}>
          USD{showTrend ? ' · 7d chart' : ''} · 24h change{oldest ? ` · ${when(oldest)}` : ''}
        </Text>
      </View>
      <SortControl order={order} onChange={sort} />
      {crypto.note ? <Notice message={crypto.note} /> : null}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          rowGap: 10,
        }}
      >
        {list.map((id) => {
          const q = prices.get(id)
          return (
            <PriceCard
              key={id}
              {...assets[id]}
              pinned={pinned.includes(id)}
              hint="Opens chart and discussion"
              price={q && priceText(q.price)}
              change={q?.change24h}
              stale={q && stalePrice(q, now)}
              trend={q?.week}
              loading={crypto.loading}
              showTrend={showTrend}
              open={() => openCoin(id)}
            />
          )
        })}
        {!list.length ? (
          <Text style={[s.body, { color: c.muted }]}>No coins match your search.</Text>
        ) : null}
      </View>
      <Attribution />
    </>,
    crypto.loading,
  )
}
