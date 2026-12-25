import { useEffect, useState } from 'react'
import { AppState, Text, View } from 'react-native'
import { apiOrigin } from './api'
import { marketLabels, parseSummary, type Summary } from './market'
import { Link, s, useColors } from './ui'

// Keep the current result in the active Markets screen while opening an issuer or filing.
export function useMarketSummary(visible: boolean) {
  const [data, setData] = useState<Summary | null>(null)
  const [failed, setFailed] = useState(false)
  const [retryAt, setRetryAt] = useState(0)
  const [active, setActive] = useState(AppState.currentState !== 'background')
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setActive(state === 'active')
      if (state !== 'active') setData(null)
    })
    return () => sub.remove()
  }, [])
  useEffect(() => {
    const origin = apiOrigin()
    if (!visible || !active || !origin || !__DEV__ || data || retryAt || failed) return
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 13000)
    let mounted = true
    fetch(`${origin}/v1/market`, {
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'error',
    })
      .then(async (response) => {
        if (!mounted || response.status === 404) return
        if (response.status === 429) {
          const seconds = Number(response.headers.get('Retry-After'))
          if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 86400) throw new Error()
          setRetryAt(Date.now() + seconds * 1000)
          return
        }
        if (!response.ok) throw new Error()
        const snapshot = parseSummary(await response.json(), Date.now())
        if (mounted) setData(snapshot)
      })
      .catch(() => {
        if (mounted) setFailed(true)
      })
      .finally(() => clearTimeout(timeout))
    return () => {
      mounted = false
      controller.abort()
      clearTimeout(timeout)
    }
  }, [active, visible, data, retryAt, failed])
  useEffect(() => {
    if (!retryAt) return
    const timer = setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()))
    return () => clearTimeout(timer)
  }, [retryAt])
  useEffect(() => {
    if (!data) return
    const timer = setTimeout(
      () => setData(null),
      Math.max(0, Math.min(300000, Date.parse(data.expiresAt) - Date.now())),
    )
    return () => clearTimeout(timer)
  }, [data])
  return { data: active ? data : null, failed, retryAt, retry: () => setFailed(false) }
}

export function MarketSummary({
  data,
  failed,
  retryAt,
  retry,
}: ReturnType<typeof useMarketSummary>) {
  const c = useColors()
  if (failed) return <Link label="Market summary unavailable · Retry" onPress={retry} />
  if (retryAt)
    return (
      <Text style={[s.small, { color: c.muted }]}>
        Stock summary will refresh at {new Date(retryAt).toLocaleTimeString()}.
      </Text>
    )
  if (!data) return null
  const { up, down, flat, total, proxy, stale } = data
  const green = c.gain
  const red = c.loss
  const tone = proxy === 'up' ? green : proxy === 'down' ? red : c.muted
  const missing = total - up - down - flat
  return (
    <View
      style={{
        backgroundColor: c.panel,
        borderColor: c.line,
        borderWidth: 1,
        borderRadius: 16,
        padding: 16,
        gap: 12,
      }}
    >
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Text style={[s.label, { color: c.ink }]}>Market proxy: SPY</Text>
        <Text style={[s.label, { color: tone }]}>{marketLabels[proxy]}</Text>
      </View>
      <Text style={[s.small, { color: c.muted }]}>
        Neutral from −0.8% to +0.8% vs. adjusted close
      </Text>
      <View
        style={{
          flexDirection: 'row',
          height: 6,
          borderRadius: 3,
          overflow: 'hidden',
          backgroundColor: c.line,
        }}
        accessible={false}
      >
        <View style={{ width: `${(100 * up) / total}%`, backgroundColor: green }} />
        <View style={{ width: `${(100 * flat) / total}%`, backgroundColor: c.muted }} />
        <View style={{ width: `${(100 * down) / total}%`, backgroundColor: red }} />
      </View>
      <Text style={[s.label, { color: c.ink }]}>
        {missing === total ? 'No fresh stock quotes' : `${up} up · ${flat} flat · ${down} down`}
      </Text>
      {missing ? (
        <Text style={[s.small, { color: c.muted }]}>
          {missing} of {total} unavailable{stale ? ` (${stale} stale)` : ''}
        </Text>
      ) : null}
      <Text style={[s.small, { color: c.muted }]}>
        Tiingo · {total} stocks · Checked{' '}
        {new Date(data.checkedAt).toLocaleTimeString(undefined, {
          hour: 'numeric',
          minute: '2-digit',
        })}
      </Text>
    </View>
  )
}
