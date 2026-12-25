import * as SecureStore from 'expo-secure-store'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native'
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
}: {
  userId: string
  prices: Map<Asset, Quote>
  now: number
}) {
  const c = useColors()
  const key = `ticker.holdings.${userId}`
  const [holdings, set] = useState<Holdings>()
  const [editing, edit] = useState<Asset | 'add'>()
  const [query, search] = useState('')
  const [units, enter] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  useEffect(() => {
    let active = true
    SecureStore.getItemAsync(key)
      .then((value) => {
        if (active) set(decodeHoldings(value))
      })
      .catch(() => {
        if (active) warn('Couldn’t read holdings. Reopen Portfolio to retry.')
      })
    return () => {
      active = false
    }
  }, [key])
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
  return (
    <>
      <View style={{ gap: 8 }}>
        <Text style={[s.label, { color: c.muted }]}>Estimated value · USD</Text>
        <Text style={[s.title, { color: c.ink }]}>
          {total === null ? 'Unavailable' : formatCents(total)}
        </Text>
        {total !== null && oldest ? (
          <Text style={[s.small, { color: c.muted }]}>Oldest price · {when(oldest)}</Text>
        ) : null}
        {total === null ? (
          <Text style={[s.small, { color: c.muted }]}>
            A price is stale or missing. Refresh to see a complete total.
          </Text>
        ) : null}
        <Text style={[s.small, { color: c.muted }]}>
          Manual holdings are private to this account on this device.
        </Text>
      </View>
      <Button label="Add a holding" onPress={() => choose('add')} />
      {held.map((id) => {
        const q = prices.get(id)
        const amount = holdings[id] ?? ''
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityHint="Edit holding"
            onPress={() => choose(id)}
            style={[
              s.row,
              {
                flexWrap: 'wrap',
                borderTopWidth: 1,
                borderColor: c.line,
                paddingTop: 16,
                justifyContent: 'space-between',
              },
            ]}
          >
            <View style={{ gap: 4 }}>
              <Text style={[s.label, { color: c.ink }]}>{assets[id].symbol}</Text>
              <Text style={[s.small, { color: c.muted }]}>{amount} units</Text>
            </View>
            <Text style={[s.label, { color: c.ink }]}>
              {q && !stalePrice(q, now)
                ? formatCents(positionCents(amount, q.price))
                : 'Unavailable'}
            </Text>
          </Pressable>
        )
      })}
      {held.length ? <Attribution /> : null}
    </>
  )
}
