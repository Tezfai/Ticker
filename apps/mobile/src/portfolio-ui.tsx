import * as SecureStore from 'expo-secure-store'
import ArrowLeftRight from 'lucide-react-native/icons/arrow-left-right'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Eye from 'lucide-react-native/icons/eye'
import EyeOff from 'lucide-react-native/icons/eye-off'
import Pencil from 'lucide-react-native/icons/pencil'
import Plus from 'lucide-react-native/icons/plus'
import Wallet from 'lucide-react-native/icons/wallet'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { formatShortDate } from './chart'
import { changeColor } from './colors'
import { type Asset, changeText, type Quote, when } from './crypto'
import { Attribution, usePreview } from './crypto-ui'
import {
  currencyOf,
  dayMove,
  decodeHoldings,
  formatCents,
  freshPrices,
  type Holdings,
  holdingSearch,
  kindNames,
  kindOf,
  type Line,
  labelOf,
  type Money,
  positionCents,
  shareText,
  signedCents,
  validUnits,
  valueHoldings,
} from './holdings'
import { marketStale, parseList } from './market'
import { Card } from './quant-parts'
import { Button, Field, Link, Notice, s, useColors } from './ui'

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
  const key = `ticker.holdings.${userId}`
  const [saved, set] = useState<{ holdings: Holdings; masked: boolean; show: Money }>()
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const waiting = (shown || peek) && !saved
  useEffect(() => {
    if (!waiting) return
    let active = true
    warn('')
    Promise.all([key, `${key}.mask`, `${key}.currency`].map((k) => SecureStore.getItemAsync(k)))
      .then(([value, privacy, currency]) => {
        if (active)
          set({
            holdings: decodeHoldings(value),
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
  }, [key, waiting])
  const holdings = saved?.holdings
  const show = saved?.show ?? 'USD'
  const held = useMemo(() => Object.keys(holdings ?? {}), [holdings])
  const holds = (kind: string) => held.some((id) => kindOf(id) === kind)
  const us = usePreview('markets/USD', parseList, attempt, shown && holds('USD'))
  const ca = usePreview('markets/CAD', parseList, attempt, shown && holds('CAD'))
  const mixed = held.some((id) => currencyOf(id) !== show)
  const fx = usePreview('markets/FX', parseList, attempt, shown && mixed)
  const pair = fx.data?.prices.get('USDCAD')
  const rate = pair && !marketStale(pair.at, now) ? pair : null
  const prices = useMemo(
    () => freshPrices(held, coins, { USD: us.data?.prices, CAD: ca.data?.prices }, now),
    [held, coins, us.data, ca.data, now],
  )
  const valued = useMemo(
    () => valueHoldings(holdings ?? {}, prices, show, rate?.price ?? null),
    [holdings, prices, show, rate],
  )
  async function keep(suffix: string, value: string, next: Partial<NonNullable<typeof saved>>) {
    if (busy || !saved) return false
    setBusy(true)
    warn('')
    try {
      await SecureStore.setItemAsync(`${key}${suffix}`, value)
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
    held,
    masked: saved?.masked ?? true,
    show,
    rate,
    prices,
    valued,
    busy,
    error,
    warn,
    loading: us.loading || ca.loading || fx.loading,
    note: us.note || ca.note || fx.note,
    save: (next: Holdings) => keep('', JSON.stringify(next), { holdings: next }),
    toggleMask: () => {
      const masked = !saved?.masked
      return keep('.mask', masked ? 'hidden' : 'visible', { masked })
    },
    toggleCurrency: () => {
      const next = show === 'USD' ? 'CAD' : 'USD'
      return keep('.currency', next, { show: next })
    },
  }
}
export type PortfolioHandle = ReturnType<typeof usePortfolio>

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
  comingUp,
}: {
  book: PortfolioHandle
  /** Pinned coins and stocks, offered as a quick start. */
  pins: string[]
  open: (id: string) => void
  openRisk: () => void
  /** The next dates of held stocks. */
  comingUp: ReactNode
}) {
  const c = useColors()
  const [editing, edit] = useState<string | 'add'>()
  const [query, search] = useState('')
  const [units, enter] = useState('')
  const { holdings, held, masked, show, valued, busy, error, warn } = book
  if (!holdings) return error ? <Notice message={error} /> : <ActivityIndicator color={c.accent} />
  function choose(id?: string) {
    edit(id)
    enter(id && id !== 'add' ? (holdings?.[id] ?? '') : '')
    search('')
    warn('')
  }
  async function save(remove = false) {
    if (!editing || editing === 'add' || !holdings) return
    const value = units.trim().replace(/^\./, '0.')
    if (!remove && !validUnits(value)) {
      warn('Enter a positive quantity with up to 15 whole digits and 12 decimal places.')
      return
    }
    const next = { ...holdings }
    if (remove) delete next[editing]
    else next[editing] = value
    if (await book.save(next)) choose()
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
          onChangeText={enter}
          maxLength={28}
        />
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
                'The quantity will be removed from this device.',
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
            and what a fall would do. Holdings stay on this device.
          </Text>
          <Button label="Add a holding" onPress={() => choose('add')} />
        </View>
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
        Holdings stay on this device. {masked ? 'Editing reveals the quantity. ' : ''}
        {held.some((id) => kindOf(id) !== 'coin')
          ? 'Latest day means 24 hours for coins and the last trading day for stocks. '
          : ''}
        {book.rate && total !== null && lines.some((x) => x.currency !== show)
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
