import * as SecureStore from 'expo-secure-store'
import Eye from 'lucide-react-native/icons/eye'
import EyeOff from 'lucide-react-native/icons/eye-off'
import Pencil from 'lucide-react-native/icons/pencil'
import Plus from 'lucide-react-native/icons/plus'
import Wallet from 'lucide-react-native/icons/wallet'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import {
  type Asset,
  assets,
  coinSearch,
  oldestQuoteAt,
  type Quote,
  stalePrice,
  when,
} from './crypto'
import { Attribution } from './crypto-ui'
import {
  allocation,
  decodeHoldings,
  formatCents,
  type Holdings,
  positionCents,
  totalCents,
  validUnits,
} from './holdings'
import { Button, Field, Link, Notice, s, useColors } from './ui'

export function Portfolio({
  userId,
  prices,
  now,
  pins,
}: {
  pins: Asset[]
  userId: string
  prices: Map<Asset, Quote>
  now: number
}) {
  const c = useColors()
  const key = `ticker.holdings.${userId}`
  const visibilityKey = `${key}.mask`
  const [masked, mask] = useState(true)
  const [holdings, set] = useState<Holdings>()
  const [editing, edit] = useState<Asset | 'add'>()
  const [query, search] = useState('')
  const [units, enter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([SecureStore.getItemAsync(key), SecureStore.getItemAsync(visibilityKey)])
      .then(([value, privacy]) => {
        if (active) {
          set(decodeHoldings(value))
          mask(privacy === 'hidden')
        }
      })
      .catch(() => {
        if (active) warn('Couldn’t read holdings. Reopen Portfolio to retry.')
      })
    return () => {
      active = false
    }
  }, [key, visibilityKey])
  if (!holdings) return error ? <Notice message={error} /> : <ActivityIndicator color={c.accent} />
  const total = totalCents(holdings, prices, now)
  const held = Object.keys(holdings) as Asset[]
  const oldest = oldestQuoteAt(held, prices)
  function choose(id?: Asset | 'add') {
    edit(id)
    enter(id && id !== 'add' ? (holdings?.[id] ?? '') : '')
    search('')
    warn('')
  }
  async function save(remove = false) {
    if (!editing || editing === 'add' || busy || !holdings) return
    const value = units.trim().replace(/^\./, '0.')
    if (!remove && !validUnits(value)) {
      warn('Enter a positive quantity with up to 15 whole digits and 12 decimal places.')
      return
    }
    const next = { ...holdings }
    if (remove) delete next[editing]
    else next[editing] = value
    setBusy(true)
    try {
      await SecureStore.setItemAsync(key, JSON.stringify(next))
      set(next)
      choose()
    } catch {
      warn('Couldn’t save changes on this device.')
    } finally {
      setBusy(false)
    }
  }
  if (editing)
    return (
      <>
        <Link label="Cancel" disabled={busy} onPress={() => choose()} />
        {editing === 'add' ? (
          <>
            <Field
              label="Add a holding"
              placeholder="Coin or symbol"
              value={query}
              onChangeText={search}
            />
            {coinSearch(query).length ? (
              coinSearch(query).map((id) => (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  onPress={() => choose(id)}
                  style={{ minHeight: 48, justifyContent: 'center' }}
                >
                  <Text style={[s.label, { color: c.ink }]}>
                    {assets[id].symbol} · {assets[id].name}
                  </Text>
                </Pressable>
              ))
            ) : (
              <Text style={{ color: c.muted }}>No matches</Text>
            )}
          </>
        ) : (
          <>
            <Text style={[s.title, { color: c.ink }]}>{assets[editing].name}</Text>
            <Field
              label={`Total quantity in ${assets[editing].symbol}`}
              placeholder="0.00"
              keyboardType="decimal-pad"
              value={units}
              onChangeText={enter}
              maxLength={28}
            />
            {error ? <Notice message={error} /> : null}
            <Button label="Save holding" busy={busy} onPress={() => void save()} />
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
        )}
      </>
    )

  const parts = allocation(holdings, prices, now)
  const EyeIcon = masked ? EyeOff : Eye
  async function toggleMask() {
    if (busy) return
    setBusy(true)
    warn('')
    try {
      await SecureStore.setItemAsync(visibilityKey, masked ? 'visible' : 'hidden')
      mask(!masked)
    } catch {
      warn('Couldn’t update balance visibility. Try again.')
    } finally {
      setBusy(false)
    }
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
            Enter a coin and quantity to see its USD value and share of your portfolio. Holdings
            stay on this device.
          </Text>
          <Button label="Add a holding" onPress={() => choose('add')} />
        </View>
        {pins.length ? (
          <View style={{ gap: 6 }}>
            <Text style={[s.label, { color: c.muted }]}>Add from your watchlist</Text>
            {pins.slice(0, 5).map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={`Add ${assets[id].name}`}
                onPress={() => choose(id)}
                style={[s.row, { minHeight: 56, borderBottomWidth: 1, borderColor: c.line }]}
              >
                <Text style={[s.label, { color: c.ink }]}>{assets[id].symbol}</Text>
                <Text style={[s.small, { flex: 1, color: c.muted }]}>{assets[id].name}</Text>
                <Plus color={c.accent} size={18} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </>
    )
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
          <Text style={[s.label, { color: c.muted, flexShrink: 1 }]}>Estimated value · USD</Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            hitSlop={8}
            accessibilityLabel={masked ? 'Show balances' : 'Hide balances'}
            onPress={() => void toggleMask()}
            style={{ minHeight: 32, width: 36, alignItems: 'flex-end', justifyContent: 'center' }}
          >
            <EyeIcon size={20} color={c.muted} />
          </Pressable>
        </View>
        <Text
          selectable={!masked}
          style={[s.title, { color: c.ink, fontVariant: ['tabular-nums'] }]}
        >
          {masked ? '••••••' : total === null ? 'Unavailable' : formatCents(total)}
        </Text>
        {total !== null && oldest ? (
          <Text style={[s.small, { color: c.muted }]}>Oldest price · {when(oldest)}</Text>
        ) : null}
        {total === null ? (
          <Text style={[s.small, { color: c.muted }]}>
            A price is stale or missing. Refresh to see the total and allocation.
          </Text>
        ) : null}
        {parts.length > 0 ? <Allocation parts={parts} /> : null}
      </View>
      {error ? <Notice message={error} /> : null}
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
        {(parts.length ? parts.map((row) => row.id) : held).map((id) => {
          const q = prices.get(id)
          const amount = holdings[id] ?? ''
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
                <Text style={[s.label, { color: c.ink }]}>{assets[id].symbol}</Text>
                <Text style={[s.small, { color: c.muted }]}>
                  {masked ? assets[id].name : `${amount} units`}
                </Text>
              </View>
              <Text style={[s.label, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
                {!q || stalePrice(q, now)
                  ? 'Unavailable'
                  : masked
                    ? '••••'
                    : formatCents(positionCents(amount, q.price))}
              </Text>
              <Pencil size={15} color={c.muted} />
            </Pressable>
          )
        })}
      </View>
      <Text style={[s.small, { color: c.muted }]}>
        Holdings stay on this device. {masked ? 'Editing reveals the quantity.' : ''}
      </Text>
      <Attribution />
    </>
  )
}

function Allocation({ parts }: { parts: ReturnType<typeof allocation> }) {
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
    .map(({ id, tenths, cents }) => ({ symbol: assets[id].symbol, tenths, cents }))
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
            {parts.length === 1 ? 'coin' : 'coins'}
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
              {row.tenths === 0 && row.cents > 0n ? '<0.1' : (row.tenths / 10).toFixed(1)}%
            </Text>
          </View>
        ))}
      </View>
    </View>
  )
}
