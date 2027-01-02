import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import Bell from 'lucide-react-native/icons/bell'
import BellOff from 'lucide-react-native/icons/bell-off'
import BellRing from 'lucide-react-native/icons/bell-ring'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Plus from 'lucide-react-native/icons/plus'
import RotateCcw from 'lucide-react-native/icons/rotate-ccw'
import Trash2 from 'lucide-react-native/icons/trash-2'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  type AlertAssetKind,
  type AlertDelivery,
  type AlertDraft,
  type AlertKind,
  type AlertRule,
  type AlertSnapshot,
  type AlertStore,
  alertKindLabels,
  createAlertRule,
  decodeAlertStore,
  distanceToTargetPct,
  evaluateAlerts,
  formatAlertCondition,
  formatAlertPrice,
  parseThreshold,
  rearmAlertRule,
  unreadAlertCount,
  validateAlertDraft,
} from './alerts'
import { type Asset, changeText, type Quote, stalePrice, when } from './crypto'
import { type Market, type MarketPrice, marketStale } from './market'
import { RecordError, readRecord, recordKey, sessionStore } from './sessionStore'
import { twoWays } from './typed'
import { Button, Field, Heading, Link, Notice, RecordNotice, Screen, s, useColors } from './ui'

const store = sessionStore(SecureStore)
const emptyStore: AlertStore = { rules: [], deliveries: [] }

export function useAlerts(userId: string) {
  const key = recordKey('alerts', userId)
  const [data, setData] = useState<AlertStore>(emptyStore)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dataRef = useRef<AlertStore>(emptyStore)
  /** False until the list was read, so that a failed read never leads to an overwrite. */
  const loadedRef = useRef(false)
  const [damaged, setDamaged] = useState(false)
  const read = useCallback(() => readRecord(store, key, 'alerts', decodeAlertStore), [key])
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())

  useEffect(() => {
    let active = true
    loadedRef.current = false
    setLoaded(false)
    read()
      .then(
        (value) => {
          if (!active) return
          dataRef.current = value
          loadedRef.current = true
          setData(value)
        },
        (e) => {
          if (!active) return
          setDamaged(e instanceof RecordError && e.damaged)
          setError(e.message)
        },
      )
      .finally(() => {
        if (active) setLoaded(true)
      })
    return () => {
      active = false
    }
  }, [read])

  const enqueue = useCallback(
    (mutator: (current: AlertStore) => AlertStore | null, trackBusy = true): Promise<boolean> => {
      const task = queueRef.current.then(async () => {
        // Price checks wait for the list. Only a change by the reader tries to read it again.
        if (!loadedRef.current && !trackBusy) return false
        if (trackBusy) {
          setBusy(true)
          setError('')
        }
        try {
          if (!loadedRef.current) {
            const value = await read()
            dataRef.current = value
            loadedRef.current = true
            setData(value)
          }
          const next = mutator(dataRef.current)
          if (!next) return false
          await store.setItem(key, JSON.stringify(next))
          dataRef.current = next
          setData(next)
          return true
        } catch (e) {
          if (e instanceof RecordError) setDamaged(e.damaged)
          if (trackBusy) {
            setError(e instanceof Error ? e.message : 'Couldn’t save alert changes.')
          }
          return false
        } finally {
          if (trackBusy) setBusy(false)
        }
      })
      queueRef.current = task.catch(() => {})
      return task
    },
    [key, read],
  )

  const addRule = useCallback(
    (draft: AlertDraft) =>
      enqueue((current) => {
        const rule = createAlertRule(draft, Crypto.randomUUID(), Date.now(), current.rules)
        return { ...current, rules: [rule, ...current.rules] }
      }),
    [enqueue],
  )

  const toggleRule = useCallback(
    (id: string) =>
      enqueue((current) => ({
        ...current,
        rules: current.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
      })),
    [enqueue],
  )

  const rearmRule = useCallback(
    (id: string) =>
      enqueue((current) => ({
        ...current,
        rules: current.rules.map((r) => (r.id === id ? rearmAlertRule(r) : r)),
      })),
    [enqueue],
  )

  const removeRule = useCallback(
    (id: string) =>
      enqueue((current) => ({
        ...current,
        rules: current.rules.filter((r) => r.id !== id),
      })),
    [enqueue],
  )

  const markRead = useCallback(
    (deliveryId: string) =>
      enqueue((current) => {
        if (!current.deliveries.some((d) => d.id === deliveryId && !d.read)) return null
        return {
          ...current,
          deliveries: current.deliveries.map((d) =>
            d.id === deliveryId ? { ...d, read: true } : d,
          ),
        }
      }, false),
    [enqueue],
  )

  const markAllRead = useCallback(
    () =>
      enqueue((current) => {
        if (!current.deliveries.some((d) => !d.read)) return null
        return {
          ...current,
          deliveries: current.deliveries.map((d) => (d.read ? d : { ...d, read: true })),
        }
      }),
    [enqueue],
  )

  const clearDeliveries = useCallback(
    () =>
      enqueue((current) => {
        if (!current.deliveries.length) return null
        return { ...current, deliveries: [] }
      }),
    [enqueue],
  )

  const evaluate = useCallback(
    (snapshot: AlertSnapshot, nowMs: number) =>
      enqueue((current) => {
        if (!current.rules.some((r) => r.enabled)) return null
        const result = evaluateAlerts(current.rules, current.deliveries, snapshot, nowMs, () =>
          Crypto.randomUUID(),
        )
        if (!result.changed) return null
        return { rules: result.rules, deliveries: result.deliveries }
      }, false),
    [enqueue],
  )

  const clearError = useCallback(() => setError(''), [])
  /** Only for a damaged list, after the reader confirmed it. */
  const reset = async () => {
    if (!damaged) return
    try {
      await store.removeItem(key)
      loadedRef.current = true
      setDamaged(false)
      setError('')
    } catch {
      setError('Couldn’t delete the damaged alerts. Try again.')
    }
  }

  return {
    rules: data.rules,
    deliveries: data.deliveries,
    unreadCount: unreadAlertCount(data.deliveries),
    loaded,
    busy,
    error,
    clearError,
    damaged,
    reset,
    addRule,
    toggleRule,
    rearmRule,
    removeRule,
    markRead,
    markAllRead,
    clearDeliveries,
    evaluate,
  }
}

export type AlertsHandle = ReturnType<typeof useAlerts>

function StatusPill({ label, color }: { label: string; color: string }) {
  const c = useColors()
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: c.line,
        backgroundColor: c.bg,
      }}
    >
      <Text style={{ fontSize: 11.5, fontWeight: '600', color }}>{label}</Text>
    </View>
  )
}

function ruleStatus(rule: AlertRule, c: ReturnType<typeof useColors>) {
  if (rule.enabled) {
    return {
      label: rule.kind === 'sec_filing' && rule.triggeredAt ? 'Watching' : 'Active',
      color: c.gain,
    }
  }
  if (rule.triggeredAt) {
    return { label: 'Triggered', color: c.accent }
  }
  return { label: 'Paused', color: c.muted }
}

function RuleRow({
  rule,
  currentPrice,
  alerts,
  onOpenAsset,
}: {
  rule: AlertRule
  currentPrice: number | null
  alerts: AlertsHandle
  onOpenAsset?: () => void
}) {
  const c = useColors()
  const status = ruleStatus(rule, c)
  const dist =
    rule.kind !== 'sec_filing' && rule.enabled
      ? distanceToTargetPct(currentPrice, rule.threshold)
      : null
  const isTriggeredPrice = !rule.enabled && rule.triggeredAt !== null && rule.kind !== 'sec_filing'

  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 14,
        padding: 13,
        gap: 8,
      }}
    >
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }]}>
        {onOpenAsset ? (
          <Pressable
            accessibilityRole="button"
            onPress={onOpenAsset}
            style={[s.row, { gap: 4, flexShrink: 1 }]}
          >
            <Text style={[s.label, { color: c.ink }]}>{rule.symbol}</Text>
            <ChevronRight size={15} color={c.muted} />
          </Pressable>
        ) : (
          <Text style={[s.label, { color: c.ink }]}>{formatAlertCondition(rule)}</Text>
        )}
        <StatusPill label={status.label} color={status.color} />
      </View>

      {onOpenAsset ? (
        <Text style={[s.small, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
          {formatAlertCondition(rule)}
        </Text>
      ) : null}

      <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
        {dist !== null && currentPrice !== null ? (
          <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
            {changeText(dist)} from {formatAlertPrice(currentPrice, rule.assetKind, rule.currency)}
          </Text>
        ) : rule.triggeredAt ? (
          <Text style={[s.small, { color: c.muted }]}>Last triggered {when(rule.triggeredAt)}</Text>
        ) : (
          <Text style={[s.small, { color: c.muted }]}>Created {when(rule.createdAt)}</Text>
        )}
      </View>

      <View style={[s.row, { gap: 14, flexWrap: 'wrap', paddingTop: 2 }]}>
        {isTriggeredPrice ? (
          <Pressable
            accessibilityRole="button"
            disabled={alerts.busy}
            onPress={() => void alerts.rearmRule(rule.id)}
            style={[s.row, { gap: 5, minHeight: 36 }]}
          >
            <RotateCcw size={14} color={c.accent} />
            <Text style={{ fontSize: 13.5, fontWeight: '600', color: c.accent }}>Re-arm</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={alerts.busy}
            onPress={() => void alerts.toggleRule(rule.id)}
            style={[s.row, { gap: 5, minHeight: 36 }]}
          >
            {rule.enabled ? (
              <BellOff size={14} color={c.muted} />
            ) : (
              <Bell size={14} color={c.accent} />
            )}
            <Text
              style={{
                fontSize: 13.5,
                fontWeight: '600',
                color: rule.enabled ? c.muted : c.accent,
              }}
            >
              {rule.enabled ? 'Pause' : 'Resume'}
            </Text>
          </Pressable>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${rule.symbol} alert`}
          disabled={alerts.busy}
          onPress={() => void alerts.removeRule(rule.id)}
          style={[s.row, { gap: 5, minHeight: 36, marginLeft: 'auto' }]}
        >
          <Trash2 size={14} color={c.muted} />
          <Text style={{ fontSize: 13, fontWeight: '600', color: c.muted }}>Remove</Text>
        </Pressable>
      </View>
    </View>
  )
}

function formatPreset(price: number, factor: number, fx: boolean) {
  const value = price * factor
  if (fx) return value.toFixed(4)
  if (value >= 1) return value.toFixed(2)
  return Number(value.toPrecision(5)).toString()
}

export function AlertSection({
  assetKind,
  assetId,
  symbol,
  currency,
  currentPrice,
  stale,
  alerts,
  onOpenCenter,
}: {
  assetKind: AlertAssetKind
  assetId: string
  symbol: string
  currency: 'USD' | 'CAD'
  currentPrice: number | null
  stale: boolean
  alerts: AlertsHandle
  onOpenCenter?: () => void
}) {
  const c = useColors()
  const fx = assetKind === 'FX'
  const canSec = assetKind === 'USD'
  const kinds: AlertKind[] = canSec
    ? ['price_above', 'price_below', 'sec_filing']
    : ['price_above', 'price_below']

  const [creating, setCreating] = useState(false)
  const [kind, setKind] = useState<AlertKind>('price_above')
  const [target, setTarget] = useState('')
  const [highImpactOnly, setHighImpactOnly] = useState(true)
  const [formError, setFormError] = useState('')

  const livePrice = !stale && currentPrice ? currentPrice : null
  const matching = alerts.rules.filter((r) => r.assetKind === assetKind && r.assetId === assetId)
  const parsed = kind === 'sec_filing' ? null : parseThreshold(target)
  const previewDistance =
    kind !== 'sec_filing' && typeof parsed === 'number'
      ? distanceToTargetPct(livePrice, parsed)
      : null

  async function submit() {
    setFormError('')
    let threshold: number | null = null
    if (kind !== 'sec_filing') {
      const value = parseThreshold(target)
      if (value === null || value === 'invalid') {
        setFormError(twoWays(target) ?? 'Enter a positive target price.')
        return
      }
      threshold = value
    }
    const draft: AlertDraft = {
      assetKind,
      assetId,
      symbol,
      currency,
      kind,
      threshold,
      highImpactOnly: kind === 'sec_filing' ? highImpactOnly : false,
    }
    const issue = validateAlertDraft(draft, alerts.rules)
    if (issue) {
      setFormError(issue)
      return
    }
    const ok = await alerts.addRule(draft)
    if (ok) {
      setTarget('')
      setCreating(false)
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Text accessibilityRole="header" style={{ color: c.ink, fontSize: 21, fontWeight: '600' }}>
          {canSec ? 'Price & SEC alerts' : 'Price alerts'}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setFormError('')
            alerts.clearError()
            setCreating((v) => !v)
          }}
          style={[s.row, { gap: 5, minHeight: 40 }]}
        >
          <Plus size={16} color={c.accent} />
          <Text style={[s.label, { color: c.accent }]}>{creating ? 'Cancel' : 'Add alert'}</Text>
        </Pressable>
      </View>

      <RecordNotice what="alerts" {...alerts} />

      {creating ? (
        <View
          style={{
            backgroundColor: c.panel,
            borderColor: c.line,
            borderWidth: 1,
            borderRadius: 16,
            padding: 15,
            gap: 12,
          }}
        >
          <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
            {kinds.map((opt) => {
              const active = opt === kind
              return (
                <Pressable
                  key={opt}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => {
                    setKind(opt)
                    setFormError('')
                  }}
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 7,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: active ? c.accent : c.line,
                    backgroundColor: active ? c.tint : 'transparent',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '600',
                      color: active ? c.accent : c.muted,
                    }}
                  >
                    {alertKindLabels[opt]}
                  </Text>
                </Pressable>
              )
            })}
          </View>

          {kind !== 'sec_filing' ? (
            <>
              <Field
                label={`Target price (${currency})`}
                value={target}
                onChangeText={(text) => {
                  setTarget(text)
                  setFormError('')
                }}
                keyboardType="decimal-pad"
                placeholder={
                  livePrice
                    ? formatPreset(livePrice, kind === 'price_above' ? 1.05 : 0.95, fx)
                    : 'e.g. 250.00'
                }
              />
              {livePrice ? (
                <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
                  {(kind === 'price_above' ? [1.03, 1.05, 1.1] : [0.97, 0.95, 0.9]).map(
                    (factor) => {
                      const pct = Math.round((factor - 1) * 100)
                      const label = pct > 0 ? `+${pct}%` : `${pct}%`
                      return (
                        <Pressable
                          key={label}
                          accessibilityRole="button"
                          onPress={() => {
                            setTarget(formatPreset(livePrice, factor, fx))
                            setFormError('')
                          }}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 9,
                            borderWidth: 1,
                            borderColor: c.line,
                            backgroundColor: c.bg,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12.5,
                              fontWeight: '600',
                              color: pct > 0 ? c.gain : c.loss,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {label} ({formatPreset(livePrice, factor, fx)})
                          </Text>
                        </Pressable>
                      )
                    },
                  )}
                </View>
              ) : null}
              {previewDistance !== null && livePrice !== null ? (
                <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
                  Target is {changeText(previewDistance)} from current{' '}
                  {formatAlertPrice(livePrice, assetKind, currency)}.
                </Text>
              ) : null}
            </>
          ) : (
            <View style={{ gap: 8 }}>
              <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
                {[
                  { label: 'High impact only', value: true },
                  { label: 'All SEC filings', value: false },
                ].map((opt) => {
                  const active = highImpactOnly === opt.value
                  return (
                    <Pressable
                      key={opt.label}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      onPress={() => setHighImpactOnly(opt.value)}
                      style={{
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: active ? c.accent : c.line,
                        backgroundColor: active ? c.tint : 'transparent',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: '600',
                          color: active ? c.accent : c.muted,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
              <Text style={[s.small, { color: c.muted }]}>
                Triggers only on new EDGAR filings published after this alert is created.
              </Text>
            </View>
          )}

          {formError ? <Notice message={formError} /> : null}
          <Button label="Save alert" busy={alerts.busy} onPress={() => void submit()} />
        </View>
      ) : null}

      {matching.length > 0 ? (
        <View style={{ gap: 8 }}>
          {matching.map((rule) => (
            <RuleRow key={rule.id} rule={rule} currentPrice={livePrice} alerts={alerts} />
          ))}
        </View>
      ) : !creating ? (
        <Text style={[s.small, { color: c.muted }]}>
          No alerts for {symbol}. Add a price threshold
          {canSec ? ' or new SEC filing trigger' : ''} to track automatically on fresh updates.
        </Text>
      ) : null}

      {onOpenCenter && alerts.deliveries.length > 0 ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <Link
            label={
              alerts.unreadCount > 0
                ? `Open Alert Center (${alerts.unreadCount} unread)`
                : 'Open Alert Center'
            }
            onPress={onOpenCenter}
          />
        </View>
      ) : null}
    </View>
  )
}

export function AlertBellButton({
  unreadCount,
  onPress,
}: {
  unreadCount: number
  onPress: () => void
}) {
  const c = useColors()
  const active = unreadCount > 0
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={active ? `Alerts, ${unreadCount} unread` : 'Alerts'}
      onPress={onPress}
      style={[s.icon, { borderColor: active ? c.accent : c.line, position: 'relative' }]}
    >
      {active ? <BellRing size={18} color={c.accent} /> : <Bell size={18} color={c.ink} />}
      {active ? (
        <View
          style={{
            position: 'absolute',
            top: -4,
            right: -4,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            paddingHorizontal: 4,
            backgroundColor: c.accent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: c.onButton }}>
            {unreadCount > 9 ? '9+' : unreadCount}
          </Text>
        </View>
      ) : null}
    </Pressable>
  )
}

export function AlertCenter({
  alerts,
  coinPrices,
  marketPrices,
  now,
  refreshing,
  onRefresh,
  back,
  onOpenCoin,
  onOpenMarket,
  onOpenEvent,
}: {
  alerts: AlertsHandle
  coinPrices: Map<Asset, Quote>
  marketPrices: Partial<Record<Market, Map<string, MarketPrice>>>
  now: number
  refreshing: boolean
  onRefresh: () => void
  back: () => void
  onOpenCoin: (id: Asset) => void
  onOpenMarket: (section: Market, symbol: string) => void
  onOpenEvent: (eventId: string) => void
}) {
  const c = useColors()
  const [view, setView] = useState<'inbox' | 'rules'>(
    alerts.deliveries.length > 0 ? 'inbox' : 'rules',
  )

  function currentPriceFor(rule: AlertRule): number | null {
    if (rule.assetKind === 'coin') {
      const q = coinPrices.get(rule.assetId as Asset)
      return q && !stalePrice(q, now) ? q.price : null
    }
    const q = marketPrices[rule.assetKind]?.get(rule.assetId)
    return q && !marketStale(q.at, now) ? q.price : null
  }

  function openDelivery(delivery: AlertDelivery) {
    void alerts.markRead(delivery.id)
    if (delivery.eventId) {
      onOpenEvent(delivery.eventId)
      return
    }
    if (delivery.assetKind === 'coin') {
      onOpenCoin(delivery.assetId as Asset)
      return
    }
    onOpenMarket(delivery.assetKind, delivery.assetId)
  }

  const activeRuleCount = alerts.rules.filter((r) => r.enabled).length

  return (
    <Screen back={back} onRefresh={onRefresh} refreshing={refreshing}>
      <Heading
        title="Alert Center"
        note="Deterministic price and SEC filing triggers evaluated only against fresh market data."
      />

      <View style={[s.row, { gap: 8 }]}>
        {[
          {
            id: 'inbox' as const,
            label:
              alerts.unreadCount > 0
                ? `Inbox (${alerts.unreadCount} new)`
                : `Inbox (${alerts.deliveries.length})`,
          },
          { id: 'rules' as const, label: `Rules (${activeRuleCount} active)` },
        ].map((tabItem) => {
          const active = view === tabItem.id
          return (
            <Pressable
              key={tabItem.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setView(tabItem.id)}
              style={{
                minHeight: 42,
                paddingHorizontal: 14,
                borderRadius: 12,
                justifyContent: 'center',
                backgroundColor: active ? c.tint : c.panel,
                borderWidth: 1,
                borderColor: active ? c.accent : c.line,
              }}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: '600',
                  color: active ? c.accent : c.muted,
                }}
              >
                {tabItem.label}
              </Text>
            </Pressable>
          )
        })}
      </View>

      <RecordNotice what="alerts" {...alerts} />

      {view === 'inbox' ? (
        <View style={{ gap: 10 }}>
          {alerts.deliveries.length > 0 ? (
            <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              {alerts.unreadCount > 0 ? (
                <Link
                  label="Mark all read"
                  disabled={alerts.busy}
                  onPress={() => void alerts.markAllRead()}
                />
              ) : (
                <Text style={[s.small, { color: c.muted }]}>All caught up</Text>
              )}
              <Link
                label="Clear history"
                disabled={alerts.busy}
                onPress={() => void alerts.clearDeliveries()}
              />
            </View>
          ) : null}

          {alerts.deliveries.length > 0 ? (
            alerts.deliveries.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityHint="Opens the alerted security or SEC event"
                onPress={() => openDelivery(item)}
                style={({ pressed }) => ({
                  backgroundColor: c.panel,
                  borderColor: item.read ? c.line : c.accent,
                  borderWidth: 1,
                  borderRadius: 15,
                  padding: 14,
                  gap: 6,
                  opacity: pressed ? 0.72 : 1,
                })}
              >
                <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
                  <View style={[s.row, { gap: 7 }]}>
                    {!item.read ? (
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: c.accent,
                        }}
                      />
                    ) : null}
                    <Text style={[s.small, { color: c.accent, fontWeight: '600' }]}>
                      {item.eventId ? 'SEC filing' : 'Price alert'} · {item.symbol}
                    </Text>
                  </View>
                  <Text style={[s.small, { color: c.muted }]}>{when(item.triggeredAt)}</Text>
                </View>
                <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
                  <Text style={[s.label, { color: c.ink, flex: 1, fontSize: 16 }]}>
                    {item.title}
                  </Text>
                  <ChevronRight size={16} color={c.muted} />
                </View>
                <Text style={[s.small, { color: c.muted }]}>{item.detail}</Text>
              </Pressable>
            ))
          ) : (
            <View
              style={{
                backgroundColor: c.panel,
                borderColor: c.line,
                borderWidth: 1,
                borderRadius: 16,
                padding: 18,
                gap: 8,
              }}
            >
              <Text style={[s.label, { color: c.ink }]}>No triggered alerts yet</Text>
              <Text style={[s.small, { color: c.muted }]}>
                Triggered price crossings and new SEC filings will appear here with one-tap links to
                the chart or filing event page.
              </Text>
            </View>
          )}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {alerts.rules.length > 0 ? (
            alerts.rules.map((rule) => (
              <RuleRow
                key={rule.id}
                rule={rule}
                currentPrice={currentPriceFor(rule)}
                alerts={alerts}
                onOpenAsset={() =>
                  rule.assetKind === 'coin'
                    ? onOpenCoin(rule.assetId as Asset)
                    : onOpenMarket(rule.assetKind, rule.assetId)
                }
              />
            ))
          ) : (
            <View
              style={{
                backgroundColor: c.panel,
                borderColor: c.line,
                borderWidth: 1,
                borderRadius: 16,
                padding: 18,
                gap: 8,
              }}
            >
              <Text style={[s.label, { color: c.ink }]}>No alert rules saved</Text>
              <Text style={[s.small, { color: c.muted }]}>
                Open any coin, stock, or FX pair to create a price threshold or new SEC filing
                alert.
              </Text>
            </View>
          )}
        </View>
      )}
    </Screen>
  )
}
