import * as SecureStore from 'expo-secure-store'
import ArrowLeftRight from 'lucide-react-native/icons/arrow-left-right'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Eye from 'lucide-react-native/icons/eye'
import EyeOff from 'lucide-react-native/icons/eye-off'
import Pencil from 'lucide-react-native/icons/pencil'
import Plus from 'lucide-react-native/icons/plus'
import Wallet from 'lucide-react-native/icons/wallet'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { bookStore } from './book'
import { formatShortDate } from './chart'
import { changeColor } from './colors'
import { type Asset, changeText, priceText, type Quote, when } from './crypto'
import { Attribution, usePreview } from './crypto-ui'
import { decodeHistory, encodeHistory, type History, noHistory, record } from './history'
import { historyNote } from './history-ui'
import {
  currencyOf,
  dayMove,
  formatCents,
  freshPrices,
  gainsOf,
  type Holdings,
  holdingSearch,
  kindNames,
  kindOf,
  type Line,
  labelOf,
  type Money,
  type Paid,
  positionCents,
  shareText,
  signedCents,
  validAmount,
  validUnits,
  valueHoldings,
} from './holdings'
import { marketStale, parseList } from './market'
import { Card, Choice } from './quant-parts'
import { recordKey, sessionStore } from './sessionStore'
import { twoWays, typedNumber } from './typed'
import { Button, Field, Link, Notice, s, useAndroidBack, useColors } from './ui'

/**
 * Holdings from this device, valued with the public price lists. It always asks for a whole list,
 * so no request says what is held.
 */
export function usePortfolio(
  userId: string,
  coins: Map<Asset, Quote>,
  now: number,
  attempt: number,
  shown: boolean,
  /** Read the holdings without asking for prices, for screens that only need to know what is held. */
  peek = false,
) {
  const key = recordKey('holdings', userId)
  const [saved, set] = useState<{
    holdings: Holdings
    paid: Paid
    masked: boolean
    show: Money
  }>()
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const waiting = (shown || peek) && !saved
  useEffect(() => {
    if (!waiting) return
    let active = true
    warn('')
    Promise.all([
      bookStore(SecureStore, userId)
        .read()
        .then((read) => read()),
      SecureStore.getItemAsync(`${key}.mask`),
      SecureStore.getItemAsync(`${key}.currency`),
    ])
      .then(([book, privacy, currency]) => {
        if (active)
          set({
            ...book,
            masked: privacy === 'hidden',
            show: currency === 'CAD' ? 'CAD' : 'USD',
          })
      })
      .catch(() => {
        if (active) warn('Couldn’t read holdings. Reopen Portfolio to retry.')
      })
    return () => {
      active = false
    }
  }, [key, userId, waiting])
  // Null when the record can't be read. Holdings work without it.
  const [history, remember] = useState<History | null>()
  const writing = useRef(false)
  const unread = shown && history === undefined
  useEffect(() => {
    if (!unread) return
    let active = true
    sessionStore(SecureStore)
      .getItem(recordKey('history', userId))
      .then((raw) => {
        if (!active) return
        try {
          remember(decodeHistory(raw))
        } catch {
          remember(null)
        }
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [unread, userId])
  const holdings = saved?.holdings
  const show = saved?.show ?? 'USD'
  const held = useMemo(() => Object.keys(holdings ?? {}), [holdings])
  // What was just sold still needs a price once, to tell its last move from the sale.
  const priced = useMemo(
    () => [...new Set([...held, ...Object.keys(history?.units ?? {})])],
    [held, history],
  )
  const holds = (kind: string) => priced.some((id) => kindOf(id) === kind)
  const us = usePreview('markets/USD', parseList, attempt, shown && holds('USD'))
  const ca = usePreview('markets/CAD', parseList, attempt, shown && holds('CAD'))
  const paid = saved?.paid
  // The history keeps both currencies, so the rate is needed even when all holdings share one.
  const fx = usePreview('markets/FX', parseList, attempt, shown && priced.length > 0)
  const pair = fx.data?.prices.get('USDCAD')
  const rate = pair && !marketStale(pair.at, now) ? pair : null
  const prices = useMemo(
    () => freshPrices(priced, coins, { USD: us.data?.prices, CAD: ca.data?.prices }, now),
    [priced, coins, us.data, ca.data, now],
  )
  const valued = useMemo(
    () => valueHoldings(holdings ?? {}, prices, show, rate?.price ?? null),
    [holdings, prices, show, rate],
  )
  const gains = useMemo(
    () => gainsOf(valued.lines, paid ?? {}, show, rate?.price ?? null),
    [valued, paid, show, rate],
  )
  const settled =
    !!rate &&
    (!holds('USD') || !!us.data) &&
    (!holds('CAD') || !!ca.data) &&
    (!holds('coin') || coins.size > 0)
  useEffect(() => {
    if (!shown || !holdings || !history || writing.current) return
    const total = (held: Holdings) => {
      const [USD, CAD] = (['USD', 'CAD'] as const).map(
        (money) => valueHoldings(held, prices, money, rate?.price ?? null).total,
      )
      return USD === null || CAD === null ? null : { USD, CAD }
    }
    const next = record(history, holdings, total, now, settled)
    if (!next) return
    writing.current = true
    sessionStore(SecureStore)
      .setItem(recordKey('history', userId), encodeHistory(next))
      .then(
        () => {
          writing.current = false
          remember(next)
        },
        // The next price or visit tries again.
        () => {
          writing.current = false
        },
      )
  }, [shown, holdings, history, prices, rate, now, settled, userId])
  async function keep(write: () => Promise<void>, next: Partial<NonNullable<typeof saved>>) {
    if (busy || !saved) return false
    setBusy(true)
    warn('')
    try {
      await write()
      set({ ...saved, ...next })
      return true
    } catch {
      warn('Couldn’t save changes on this device.')
      return false
    } finally {
      setBusy(false)
    }
  }
  return {
    holdings,
    paid: paid ?? {},
    held,
    masked: saved?.masked ?? true,
    show,
    rate,
    prices,
    valued,
    gains,
    history,
    busy,
    error,
    warn,
    loading: us.loading || ca.loading || fx.loading,
    note: us.note || ca.note || fx.note,
    save: (holdings: Holdings, paid: Paid) =>
      keep(() => bookStore(SecureStore, userId).write(holdings, paid), { holdings, paid }),
    forgetHistory: async () => {
      if (writing.current) return
      const done = await keep(
        () => sessionStore(SecureStore).removeItem(recordKey('history', userId)),
        {},
      )
      if (done) remember(noHistory)
    },
    toggleMask: () => {
      const masked = !saved?.masked
      return keep(() => SecureStore.setItemAsync(`${key}.mask`, masked ? 'hidden' : 'visible'), {
        masked,
      })
    },
    toggleCurrency: () => {
      const next = show === 'USD' ? 'CAD' : 'USD'
      return keep(() => SecureStore.setItemAsync(`${key}.currency`, next), { show: next })
    },
  }
}
export type PortfolioHandle = ReturnType<typeof usePortfolio>

const currencies = [
  { key: 'USD', label: 'USD' },
  { key: 'CAD', label: 'CAD' },
] as const
const unitName = (id: string) => (kindOf(id) === 'coin' ? labelOf(id).symbol : 'shares')
const list = (ids: string[]) => {
  const names = ids.map((id) => labelOf(id).symbol)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
}

/** One choice in the search and in the watchlist suggestions. */
function Pick({ id, choose }: { id: string; choose: (id: string) => void }) {
  const c = useColors()
  const { symbol, name } = labelOf(id)
  const kind = kindOf(id)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add ${name}, ${kind ? kindNames[kind] : ''}`}
      onPress={() => choose(id)}
      style={[s.row, { minHeight: 58, borderBottomWidth: 1, borderColor: c.line }]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.label, { color: c.ink }]}>{symbol}</Text>
        <Text style={[s.small, { color: c.muted }]}>
          {name}
          {kind === 'coin' ? '' : ` · ${kind}`}
        </Text>
      </View>
      <Plus color={c.accent} size={18} />
    </Pressable>
  )
}

export function Portfolio({
  book,
  pins,
  open,
  openRisk,
  openHistory,
  comingUp,
}: {
  book: PortfolioHandle
  /** Pinned coins and stocks, offered as a quick start. */
  pins: string[]
  open: (id: string) => void
  openRisk: () => void
  openHistory: () => void
  /** The next dates of held stocks. */
  comingUp: ReactNode
}) {
  const c = useColors()
  const [editing, edit] = useState<string | 'add'>()
  const [query, search] = useState('')
  const [units, enter] = useState('')
  const [amount, pay] = useState('')
  const [payWith, setPayWith] = useState<Money>('USD')
  const { holdings, paid, held, masked, show, valued, gains, busy, error, warn } = book
  useAndroidBack(editing ? () => choose() : undefined, busy)
  if (!holdings) return error ? <Notice message={error} /> : <ActivityIndicator color={c.accent} />
  function choose(id?: string) {
    edit(id)
    enter(id && id !== 'add' ? (holdings?.[id] ?? '') : '')
    const spent = id ? paid[id] : undefined
    pay(spent?.amount ?? '')
    setPayWith(spent?.currency ?? (id && kindOf(id) !== 'coin' ? currencyOf(id) : show))
    search('')
    warn('')
  }
  async function save(remove = false) {
    if (!editing || editing === 'add' || !holdings) return
    const value = typedNumber(units)
    if (!remove && !validUnits(value)) {
      warn(
        twoWays(units) ??
          'Enter a positive quantity with up to 15 whole digits and 12 decimal places.',
      )
      return
    }
    const spent = typedNumber(amount, 2)
    if (!remove && spent && !validAmount(spent)) {
      warn('Enter what you paid as a number above zero, such as 1250.50, or leave it empty.')
      return
    }
    const next = { ...holdings }
    const nextPaid = { ...paid }
    delete nextPaid[editing]
    if (remove) delete next[editing]
    else {
      next[editing] = value
      if (spent) nextPaid[editing] = { amount: spent, currency: payWith }
    }
    if (await book.save(next, nextPaid)) choose()
  }
  if (editing === 'add') {
    const matches = holdingSearch(query)
    return (
      <>
        <Link label="Cancel" onPress={() => choose()} />
        <Field
          label="Add a holding"
          placeholder="Coin or stock, such as BTC or Apple"
          value={query}
          onChangeText={search}
          clearButtonMode="while-editing"
        />
        <View>
          {matches.map((id) => (
            <Pick key={id} id={id} choose={choose} />
          ))}
          {!matches.length ? (
            <Text style={[s.body, { color: c.muted }]}>
              No matches. Ticker covers 50 coins, 24 US stocks and 6 Canadian stocks.
            </Text>
          ) : null}
        </View>
      </>
    )
  }
  if (editing) {
    const { symbol, name } = labelOf(editing)
    const unit = kindOf(editing) === 'coin' ? symbol : 'share'
    const [typedUnits, typedAmount] = [typedNumber(units), typedNumber(amount, 2)]
    const each =
      validUnits(typedUnits) && validAmount(typedAmount)
        ? Number(typedAmount) / Number(typedUnits)
        : null
    // More units with the same payment would show a gain that isn't there.
    const unmatched =
      amount !== '' && units !== holdings[editing] && amount === paid[editing]?.amount
    return (
      <>
        <Link label="Cancel" disabled={busy} onPress={() => choose()} />
        <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
          {name}
        </Text>
        <Field
          label={
            kindOf(editing) === 'coin'
              ? `Total quantity in ${symbol}`
              : `Number of ${symbol} shares`
          }
          placeholder="0.00"
          keyboardType="decimal-pad"
          value={units}
          onChangeText={(text) => {
            enter(text)
            warn('')
          }}
          maxLength={28}
        />
        <View style={{ gap: 9 }}>
          <Field
            label="What you paid in total (optional)"
            placeholder="0.00"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={(text) => {
              pay(text)
              warn('')
            }}
            maxLength={18}
          />
          <Choice options={currencies} value={payWith} onChange={setPayWith} />
          <Text style={[s.small, { color: c.muted }]}>
            {unmatched
              ? 'You changed the quantity. Change what you paid too, so that it covers all of it.'
              : each
                ? `That is about ${priceText(each)} ${payWith} for each ${unit}.`
                : 'Enter the amount for everything you hold, with fees if you like, to see your gain or loss. Leave it empty if you don’t know.'}
          </Text>
        </View>
        {error ? <Notice message={error} /> : null}
        <Button label="Save holding" busy={busy} onPress={() => void save()} />
        <Link label={`Open the ${symbol} page`} disabled={busy} onPress={() => open(editing)} />
        {holdings[editing] ? (
          <Button
            label="Remove holding"
            secondary
            disabled={busy}
            onPress={() =>
              Alert.alert(
                'Remove this holding?',
                'The quantity and what you paid will be removed from this device. Your history keeps the totals from before.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: () => void save(true) },
                ],
              )
            }
          />
        ) : null}
      </>
    )
  }
  const historyCard =
    book.history === null || book.history?.points.length ? (
      <Card onPress={openHistory} hint="Opens the history of your total">
        <View style={s.row}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>Your total over time</Text>
            <Text style={[s.small, { color: c.muted }]}>
              {book.history
                ? historyNote(book.history.points, show, masked)
                : 'Ticker can’t read the history on this phone.'}
            </Text>
          </View>
          <ChevronRight size={18} color={c.muted} />
        </View>
      </Card>
    ) : null
  if (!held.length)
    return (
      <>
        <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
          Portfolio
        </Text>
        <View
          style={{
            backgroundColor: c.panel,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: c.line,
            padding: 20,
            gap: 14,
          }}
        >
          <View
            style={{
              width: 46,
              height: 46,
              backgroundColor: c.tint,
              borderRadius: 14,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Wallet color={c.accent} size={23} />
          </View>
          <Text style={{ fontSize: 21, fontWeight: '600', letterSpacing: -0.4, color: c.ink }}>
            Track your first holding
          </Text>
          <Text style={[s.body, { color: c.muted }]}>
            Enter the coins and stocks you own to see their total value, how much rests on each one,
            and what a fall would do. Holdings stay on this device. To bring them from another
            phone, open Backup in your profile.
          </Text>
          <Button label="Add a holding" onPress={() => choose('add')} />
        </View>
        {historyCard}
        {pins.length ? (
          <View style={{ gap: 6 }}>
            <Text style={[s.label, { color: c.muted }]}>Add from your watchlist</Text>
            {pins.slice(0, 6).map((id) => (
              <Pick key={id} id={id} choose={choose} />
            ))}
          </View>
        ) : null}
      </>
    )

  const { lines, total, missing, needsRate } = valued
  const EyeIcon = masked ? EyeOff : Eye
  const day = dayMove(lines)
  const oldest = [...lines].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0]
  const byId = new Map(lines.map((x) => [x.id, x]))
  const loading = total === null && book.loading
  return (
    <>
      <View
        style={{
          backgroundColor: c.panel,
          borderWidth: 1,
          borderColor: c.line,
          borderRadius: 20,
          padding: 17,
          gap: 8,
        }}
      >
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.label, { color: c.muted, flex: 1 }]}>Estimated value</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Shown in ${show}. Switch to ${show === 'USD' ? 'CAD' : 'USD'}`}
            disabled={busy}
            hitSlop={6}
            onPress={() => void book.toggleCurrency()}
            style={({ pressed }) => [
              s.row,
              {
                gap: 6,
                minHeight: 36,
                paddingHorizontal: 11,
                borderRadius: 11,
                borderWidth: 1,
                borderColor: c.line,
                backgroundColor: c.bg,
                opacity: pressed ? 0.65 : 1,
              },
            ]}
          >
            <Text style={[s.label, { color: c.ink }]}>{show}</Text>
            <ArrowLeftRight size={14} color={c.accent} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            hitSlop={8}
            accessibilityLabel={masked ? 'Show balances' : 'Hide balances'}
            onPress={() => void book.toggleMask()}
            style={{ minHeight: 36, width: 32, alignItems: 'flex-end', justifyContent: 'center' }}
          >
            <EyeIcon size={20} color={c.muted} />
          </Pressable>
        </View>
        {loading ? (
          <ActivityIndicator color={c.accent} style={{ alignSelf: 'flex-start', height: 39 }} />
        ) : (
          <Text
            selectable={!masked}
            style={[s.title, { color: c.ink, fontVariant: ['tabular-nums'] }]}
          >
            {total === null ? 'Unavailable' : masked ? '••••••' : formatCents(total)}
          </Text>
        )}
        {day ? (
          <Text style={[s.small, { color: c.muted }]}>
            <Text style={{ color: changeColor(day.cents, c), fontWeight: '600' }}>
              {masked ? '' : `${signedCents(day.cents)} · `}
              {changeText(day.pct)}
            </Text>{' '}
            latest day{day.left.length ? `, without ${list(day.left)}` : ''}
          </Text>
        ) : null}
        {gains.total ? (
          <Text style={[s.small, { color: c.muted }]}>
            <Text style={{ color: changeColor(gains.total.pct, c), fontWeight: '600' }}>
              {masked ? '' : `${signedCents(Number(gains.total.cents))} · `}
              {changeText(gains.total.pct)}
            </Text>{' '}
            against what you paid{gains.left.length ? `, without ${list(gains.left)}` : ''}
          </Text>
        ) : gains.needsRate ? (
          <Text style={[s.small, { color: c.muted }]}>
            Your gain or loss needs the exchange rate. Refresh to try again.
          </Text>
        ) : total !== null ? (
          <Text style={[s.small, { color: c.muted }]}>
            To see your gain or loss, tap a holding and enter what you paid.
          </Text>
        ) : null}
        {total !== null && oldest ? (
          <Text style={[s.small, { color: c.muted }]}>
            Oldest price · {oldest.at.length > 10 ? when(oldest.at) : formatShortDate(oldest.at)}
          </Text>
        ) : null}
        {total === null && !loading ? (
          <Text style={[s.small, { color: c.muted }]}>
            {missing.length
              ? `No fresh price for ${list(missing)}. Refresh to see the total and shares.`
              : needsRate
                ? `The exchange rate is missing. Refresh, or switch to ${show === 'USD' ? 'CAD' : 'USD'}.`
                : ''}
          </Text>
        ) : null}
        {lines.length > 0 ? <Allocation lines={lines} /> : null}
      </View>
      {error || (total === null && !loading && book.note) ? (
        <Notice message={error || book.note} />
      ) : null}
      {historyCard}
      {lines.length > 0 ? (
        <Card onPress={openRisk} hint="Opens the risk check">
          <View style={s.row}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>Risk check</Text>
              <Text style={[s.small, { color: c.muted }]}>
                See what your total rests on, and what a fall would do to it.
              </Text>
            </View>
            <ChevronRight size={18} color={c.muted} />
          </View>
        </Card>
      ) : null}
      {held.some((id) => kindOf(id) !== 'coin') ? comingUp : null}
      <View style={{ gap: 2 }}>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text
            accessibilityRole="header"
            style={{ fontSize: 21, fontWeight: '600', color: c.ink }}
          >
            Holdings
          </Text>
          <Link label="Add a holding" disabled={busy} onPress={() => choose('add')} />
        </View>
        {(lines.length ? lines.map((x) => x.id) : held).map((id) => {
          const line = byId.get(id)
          const gain = gains.each.get(id)
          const price = book.prices.get(id)
          const { symbol, name } = labelOf(id)
          // Without a total there is no exchange rate to rely on, so show the price's own currency.
          const cents = line?.cents ?? (price && positionCents(holdings[id], price.price))
          const own = !line && price && price.currency !== show ? ` ${price.currency}` : ''
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityHint="Edit holding and view quantity"
              disabled={busy}
              onPress={() => choose(id)}
              style={[
                s.row,
                { flexWrap: 'wrap', borderTopWidth: 1, borderColor: c.line, paddingVertical: 14 },
              ]}
            >
              <View style={{ gap: 4, flexGrow: 1, flexShrink: 1 }}>
                <Text style={[s.label, { color: c.ink }]}>{symbol}</Text>
                <Text style={[s.small, { color: c.muted }]}>
                  {masked ? name : `${holdings[id]} ${unitName(id)}`}
                  {line ? ` · ${shareText(line.tenths, line.cents)}` : ''}
                </Text>
                {gain ? (
                  <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                    {gain.cents < 0n ? 'Loss ' : 'Gain '}
                    <Text style={{ color: changeColor(gain.pct, c) }}>
                      {masked ? '' : `${signedCents(Number(gain.cents))} · `}
                      {changeText(gain.pct)}
                    </Text>
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={[s.label, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                  {cents === undefined
                    ? loading
                      ? 'Loading'
                      : 'Unavailable'
                    : masked
                      ? '••••'
                      : `${formatCents(cents)}${own}`}
                </Text>
                {price && price.change !== null ? (
                  <Text
                    style={[
                      s.small,
                      { color: changeColor(price.change, c), fontVariant: ['tabular-nums'] },
                    ]}
                  >
                    {changeText(price.change)}
                  </Text>
                ) : null}
              </View>
              <Pencil size={15} color={c.muted} />
            </Pressable>
          )
        })}
      </View>
      <Text style={[s.small, { color: c.muted }]}>
        Holdings stay on this device. To keep a copy, open Backup in your profile.{' '}
        {masked ? 'Editing reveals the quantity and what you paid. ' : ''}
        {gains.total
          ? 'Gain or loss is today’s value minus what you paid. It leaves out dividends, taxes and anything you sold. '
          : ''}
        {held.some((id) => kindOf(id) !== 'coin')
          ? 'Latest day means 24 hours for coins and the last trading day for stocks. '
          : ''}
        {book.rate &&
        total !== null &&
        lines.some(
          (x) => x.currency !== show || (gains.each.has(x.id) && paid[x.id].currency !== show),
        )
          ? `Converted at ${book.rate.price.toFixed(4)} CAD for 1 USD, Bank of Canada, ${formatShortDate(book.rate.at)}.`
          : ''}
      </Text>
      {held.some((id) => kindOf(id) === 'coin') ? <Attribution /> : null}
    </>
  )
}

function Allocation({ lines: parts }: { lines: Line[] }) {
  const c = useColors()
  const colors = [
    c.accent,
    c.light ? '#6452B8' : '#BAA5FF',
    c.light ? '#9B5606' : '#F1BA75',
    c.light ? '#1168A3' : '#77BDF2',
    c.muted,
  ]
  const slices = parts
    .slice(0, 4)
    .map(({ id, tenths, cents }) => ({ symbol: labelOf(id).symbol, tenths, cents }))
  if (parts.length > 4)
    slices.push({
      symbol: 'Other',
      tenths: parts.slice(4).reduce((sum, r) => sum + r.tenths, 0),
      cents: parts.slice(4).reduce((sum, r) => sum + r.cents, 0n),
    })
  const circumference = Math.PI * 88
  return (
    <View
      style={[
        s.row,
        {
          flexWrap: 'wrap',
          gap: 21,
          paddingTop: 16,
          marginTop: 8,
          borderTopWidth: 1,
          borderColor: c.line,
        },
      ]}
    >
      <View
        accessible={false}
        style={{ width: 108, height: 108, justifyContent: 'center', alignItems: 'center' }}
      >
        <Svg width={108} height={108} viewBox="0 0 108 108">
          {slices.map(({ symbol, tenths }, i) => {
            const offset = slices.slice(0, i).reduce((sum, slice) => sum + slice.tenths, 0) / 1000
            return tenths > 0 ? (
              <Circle
                key={symbol}
                cx={54}
                cy={54}
                r={44}
                stroke={colors[i]}
                strokeWidth={15}
                fill="none"
                strokeDasharray={[(circumference * tenths) / 1000, circumference]}
                transform={`rotate(${360 * offset - 90} 54 54)`}
              />
            ) : null
          })}
        </Svg>
        <View style={{ position: 'absolute', alignItems: 'center' }}>
          <Text
            maxFontSizeMultiplier={1.25}
            style={{ fontSize: 21, fontWeight: '600', color: c.ink }}
          >
            {parts.length}
          </Text>
          <Text maxFontSizeMultiplier={1.25} style={{ fontSize: 12, color: c.muted }}>
            {parts.length === 1 ? 'holding' : 'holdings'}
          </Text>
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 130, gap: 8 }}>
        {slices.map((row, i) => (
          <View key={row.symbol} style={[s.row, { gap: 7, flexWrap: 'wrap' }]}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors[i] }} />
            <Text style={[s.small, { color: c.ink, flexGrow: 1 }]}>{row.symbol}</Text>
            <Text
              style={[s.small, { color: c.ink, fontWeight: '600', fontVariant: ['tabular-nums'] }]}
            >
              {shareText(row.tenths, row.cents)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}
