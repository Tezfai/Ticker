import { formatChartValue } from './chart'
import { type Asset, assets, type Quote, stalePrice } from './crypto'
import { type Filing, importanceLabel } from './feed'
import { catalog, type Market, type MarketPrice, marketStale, sources } from './market'
import { typedNumber } from './typed'

export const maxAlertRules = 40
export const maxAlertDeliveries = 60
export const alertKinds = ['price_above', 'price_below', 'sec_filing'] as const

export type AlertAssetKind = 'coin' | Market
export type AlertKind = (typeof alertKinds)[number]

export const alertKindLabels: Record<AlertKind, string> = {
  price_above: 'Price rises to',
  price_below: 'Price drops to',
  sec_filing: 'New SEC filing',
}

export type AlertRule = {
  id: string
  assetKind: AlertAssetKind
  assetId: string
  symbol: string
  currency: 'USD' | 'CAD'
  kind: AlertKind
  threshold: number | null
  highImpactOnly: boolean
  enabled: boolean
  rearmedCount: number
  createdAt: string
  triggeredAt: string | null
}

export type AlertDelivery = {
  id: string
  deliveryKey: string
  ruleId: string
  assetKind: AlertAssetKind
  assetId: string
  symbol: string
  title: string
  detail: string
  triggeredAt: string
  read: boolean
  eventId?: string
}

export type AlertStore = {
  rules: AlertRule[]
  deliveries: AlertDelivery[]
}

export type AlertDraft = {
  assetKind: AlertAssetKind
  assetId: string
  symbol: string
  currency: 'USD' | 'CAD'
  kind: AlertKind
  threshold: number | null
  highImpactOnly?: boolean
}

export type AlertSnapshot = {
  coinPrices?: Map<Asset, Quote>
  marketPrices?: Partial<Record<Market, Map<string, MarketPrice>>>
  filings?: Filing[]
}

export type AlertEvaluation = {
  rules: AlertRule[]
  deliveries: AlertDelivery[]
  newlyTriggered: AlertDelivery[]
  changed: boolean
}

const secAccession = /^\d{10}-\d\d-\d{6}$/
const maxThreshold = 1_000_000_000
const validAssetKinds: readonly AlertAssetKind[] = ['coin', 'USD', 'CAD', 'FX']

export function isKnownAlertAsset(assetKind: AlertAssetKind, assetId: string): boolean {
  if (assetKind === 'coin') return Object.hasOwn(assets, assetId)
  return Object.hasOwn(catalog[assetKind], assetId)
}

export function parseThreshold(raw: string): number | null | 'invalid' {
  const cleaned = typedNumber(raw)
  if (!cleaned) return null
  const value = Number(cleaned)
  if (!Number.isFinite(value) || value <= 0 || value > maxThreshold) return 'invalid'
  return value
}

export function distanceToTargetPct(
  currentPrice: number | null | undefined,
  threshold: number | null | undefined,
): number | null {
  if (
    typeof currentPrice !== 'number' ||
    !Number.isFinite(currentPrice) ||
    currentPrice <= 0 ||
    typeof threshold !== 'number' ||
    !Number.isFinite(threshold) ||
    threshold <= 0
  )
    return null
  return ((threshold - currentPrice) / currentPrice) * 100
}

export function formatAlertPrice(
  price: number,
  assetKind: AlertAssetKind,
  currency: 'USD' | 'CAD',
) {
  const fx = assetKind === 'FX'
  if (fx) return `${formatChartValue(price, true)} ${currency}`
  if (currency === 'CAD') return `${formatChartValue(price, false)} CAD`
  return formatChartValue(price, false)
}

export function formatAlertCondition(rule: AlertRule): string {
  if (rule.kind === 'sec_filing') {
    return rule.highImpactOnly ? 'New high-impact SEC filing' : 'Any new SEC filing'
  }
  const value =
    rule.threshold !== null ? formatAlertPrice(rule.threshold, rule.assetKind, rule.currency) : '—'
  return rule.kind === 'price_above' ? `Price ≥ ${value}` : `Price ≤ ${value}`
}

export function validateAlertDraft(draft: AlertDraft, existingRules: AlertRule[]): string | null {
  if (existingRules.length >= maxAlertRules) {
    return `You can save up to ${maxAlertRules} alerts on this device.`
  }
  if (
    !validAssetKinds.includes(draft.assetKind) ||
    !isKnownAlertAsset(draft.assetKind, draft.assetId)
  ) {
    return 'Unknown asset.'
  }
  if (!alertKinds.includes(draft.kind)) {
    return 'Unsupported alert type.'
  }
  if (draft.kind === 'sec_filing') {
    if (draft.assetKind !== 'USD') {
      return 'SEC filing alerts are only available for US stocks.'
    }
    const highImpact = Boolean(draft.highImpactOnly)
    if (
      existingRules.some(
        (r) =>
          r.assetKind === 'USD' &&
          r.assetId === draft.assetId &&
          r.kind === 'sec_filing' &&
          r.highImpactOnly === highImpact,
      )
    ) {
      return 'A matching SEC filing alert already exists for this stock.'
    }
    return null
  }
  const threshold = draft.threshold
  if (
    typeof threshold !== 'number' ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    threshold > maxThreshold
  ) {
    return 'Enter a positive target price.'
  }
  const duplicate = existingRules.some(
    (r) =>
      r.enabled &&
      r.assetKind === draft.assetKind &&
      r.assetId === draft.assetId &&
      r.kind === draft.kind &&
      r.threshold !== null &&
      Math.abs(r.threshold - threshold) < 1e-9,
  )
  if (duplicate) {
    return 'An identical active price alert already exists.'
  }
  return null
}

export function createAlertRule(
  draft: AlertDraft,
  id: string,
  nowMs: number,
  existingRules: AlertRule[] = [],
): AlertRule {
  const issue = validateAlertDraft(draft, existingRules)
  if (issue) throw new Error(issue)
  const symbol = draft.symbol.trim()
  if (!symbol || symbol.length > 24) throw new Error('Invalid symbol.')
  return {
    id,
    assetKind: draft.assetKind,
    assetId: draft.assetId,
    symbol,
    currency: draft.currency,
    kind: draft.kind,
    threshold: draft.kind === 'sec_filing' ? null : draft.threshold,
    highImpactOnly: draft.kind === 'sec_filing' ? Boolean(draft.highImpactOnly) : false,
    enabled: true,
    rearmedCount: 0,
    createdAt: new Date(nowMs).toISOString(),
    triggeredAt: null,
  }
}

export function rearmAlertRule(rule: AlertRule): AlertRule {
  if (rule.kind === 'sec_filing') {
    return { ...rule, enabled: true }
  }
  return {
    ...rule,
    enabled: true,
    triggeredAt: null,
    rearmedCount: rule.rearmedCount + 1,
  }
}

export function unreadAlertCount(deliveries: AlertDelivery[]): number {
  let count = 0
  for (const d of deliveries) {
    if (!d.read) count += 1
  }
  return count
}

function freshQuoteFor(
  rule: AlertRule,
  snapshot: AlertSnapshot,
  nowMs: number,
): { price: number; source: string } | null {
  if (rule.assetKind === 'coin') {
    const q = snapshot.coinPrices?.get(rule.assetId as Asset)
    if (!q || stalePrice(q, nowMs) || !Number.isFinite(q.price) || q.price <= 0) return null
    return { price: q.price, source: 'CoinGecko' }
  }
  const q = snapshot.marketPrices?.[rule.assetKind]?.get(rule.assetId)
  if (!q || marketStale(q.at, nowMs) || !Number.isFinite(q.price) || q.price <= 0) return null
  return { price: q.price, source: sources[rule.assetKind] }
}

export function evaluateAlerts(
  rules: AlertRule[],
  deliveries: AlertDelivery[],
  snapshot: AlertSnapshot,
  nowMs: number,
  makeId: (deliveryKey: string) => string = (k) => k,
): AlertEvaluation {
  const seenKeys = new Set(deliveries.map((d) => d.deliveryKey))
  const newlyTriggered: AlertDelivery[] = []
  const nowIso = new Date(nowMs).toISOString()
  let rulesChanged = false

  const nextRules = rules.map((rule) => {
    if (!rule.enabled) return rule

    if (rule.kind === 'price_above' || rule.kind === 'price_below') {
      if (rule.threshold === null) return rule
      const fresh = freshQuoteFor(rule, snapshot, nowMs)
      if (!fresh) return rule
      const crossed =
        rule.kind === 'price_above' ? fresh.price >= rule.threshold : fresh.price <= rule.threshold
      if (!crossed) return rule

      const deliveryKey = `price:${rule.id}:${rule.kind}:${rule.threshold}:${rule.rearmedCount}`
      if (seenKeys.has(deliveryKey)) return rule
      seenKeys.add(deliveryKey)

      const targetLabel = formatAlertPrice(rule.threshold, rule.assetKind, rule.currency)
      const currentLabel = formatAlertPrice(fresh.price, rule.assetKind, rule.currency)
      const directionWord = rule.kind === 'price_above' ? 'above' : 'below'

      newlyTriggered.push({
        id: makeId(deliveryKey),
        deliveryKey,
        ruleId: rule.id,
        assetKind: rule.assetKind,
        assetId: rule.assetId,
        symbol: rule.symbol,
        title: `${rule.symbol} reached ${targetLabel}`,
        detail: `Fresh ${fresh.source} price ${currentLabel} met your ${directionWord} ${targetLabel} alert.`,
        triggeredAt: nowIso,
        read: false,
      })
      rulesChanged = true
      return {
        ...rule,
        enabled: false,
        triggeredAt: nowIso,
      }
    }

    if (rule.kind === 'sec_filing' && rule.assetKind === 'USD' && snapshot.filings?.length) {
      const createdMs = Date.parse(rule.createdAt)
      const matched = snapshot.filings
        .filter(
          (f) =>
            f.symbol === rule.assetId &&
            Date.parse(f.filedAt) > createdMs &&
            (!rule.highImpactOnly || f.importance >= 3),
        )
        .sort((a, b) => Date.parse(a.filedAt) - Date.parse(b.filedAt) || a.id.localeCompare(b.id))

      let fired = false
      for (const f of matched) {
        const deliveryKey = `filing:${rule.id}:${f.id}`
        if (seenKeys.has(deliveryKey)) continue
        seenKeys.add(deliveryKey)
        fired = true
        newlyTriggered.push({
          id: makeId(deliveryKey),
          deliveryKey,
          ruleId: rule.id,
          assetKind: 'USD',
          assetId: rule.assetId,
          symbol: rule.symbol,
          title: `${rule.symbol} filed Form ${f.form}`,
          detail: `${f.title} · ${importanceLabel(f.importance)}`,
          triggeredAt: nowIso,
          read: false,
          eventId: f.id,
        })
      }
      if (fired) {
        rulesChanged = true
        return { ...rule, triggeredAt: nowIso }
      }
    }

    return rule
  })

  if (!newlyTriggered.length && !rulesChanged) {
    return { rules, deliveries, newlyTriggered: [], changed: false }
  }

  const orderedNew = [...newlyTriggered].reverse()
  const nextDeliveries = [...orderedNew, ...deliveries].slice(0, maxAlertDeliveries)
  return {
    rules: nextRules,
    deliveries: nextDeliveries,
    newlyTriggered: orderedNew,
    changed: true,
  }
}

function validRule(raw: unknown): raw is AlertRule {
  const r = raw as AlertRule
  if (
    !r ||
    typeof r.id !== 'string' ||
    !r.id ||
    !validAssetKinds.includes(r.assetKind) ||
    typeof r.assetId !== 'string' ||
    !isKnownAlertAsset(r.assetKind, r.assetId) ||
    typeof r.symbol !== 'string' ||
    !r.symbol ||
    r.symbol.length > 24 ||
    (r.currency !== 'USD' && r.currency !== 'CAD') ||
    !alertKinds.includes(r.kind) ||
    typeof r.highImpactOnly !== 'boolean' ||
    typeof r.enabled !== 'boolean' ||
    !Number.isInteger(r.rearmedCount) ||
    r.rearmedCount < 0 ||
    typeof r.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(r.createdAt)) ||
    (r.triggeredAt !== null &&
      (typeof r.triggeredAt !== 'string' || !Number.isFinite(Date.parse(r.triggeredAt))))
  )
    return false

  if (r.kind === 'sec_filing') {
    return r.assetKind === 'USD' && r.threshold === null
  }
  return (
    typeof r.threshold === 'number' &&
    Number.isFinite(r.threshold) &&
    r.threshold > 0 &&
    r.threshold <= maxThreshold
  )
}

function validDelivery(raw: unknown): raw is AlertDelivery {
  const d = raw as AlertDelivery
  return Boolean(
    d &&
      typeof d.id === 'string' &&
      d.id &&
      typeof d.deliveryKey === 'string' &&
      d.deliveryKey.length >= 3 &&
      d.deliveryKey.length <= 180 &&
      typeof d.ruleId === 'string' &&
      d.ruleId &&
      validAssetKinds.includes(d.assetKind) &&
      typeof d.assetId === 'string' &&
      isKnownAlertAsset(d.assetKind, d.assetId) &&
      typeof d.symbol === 'string' &&
      d.symbol &&
      typeof d.title === 'string' &&
      d.title &&
      typeof d.detail === 'string' &&
      d.detail &&
      typeof d.triggeredAt === 'string' &&
      Number.isFinite(Date.parse(d.triggeredAt)) &&
      typeof d.read === 'boolean' &&
      (d.eventId === undefined || (typeof d.eventId === 'string' && secAccession.test(d.eventId))),
  )
}

export function decodeAlertStore(raw: string | null): AlertStore {
  if (!raw) return { rules: [], deliveries: [] }
  try {
    const parsed = JSON.parse(raw) as Partial<AlertStore>
    if (!parsed || typeof parsed !== 'object') return { rules: [], deliveries: [] }
    const rules = Array.isArray(parsed.rules)
      ? parsed.rules.filter(validRule).slice(0, maxAlertRules)
      : []
    const seen = new Set<string>()
    const deliveries: AlertDelivery[] = []
    if (Array.isArray(parsed.deliveries)) {
      for (const item of parsed.deliveries) {
        if (!validDelivery(item) || seen.has(item.deliveryKey)) continue
        seen.add(item.deliveryKey)
        deliveries.push(item)
        if (deliveries.length >= maxAlertDeliveries) break
      }
    }
    return { rules, deliveries }
  } catch {
    return { rules: [], deliveries: [] }
  }
}
