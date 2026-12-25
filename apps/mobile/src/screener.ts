import type { Citation } from './analyst'
import { type Asset, assets, changeText, priceText, type Quote, stalePrice } from './crypto'
import { catalog, marketStale } from './market'
import { formatCompactUsd, formatMultiple, formatPercent } from './valuation'

export type ScreenerStockRow = {
  symbol: string
  company: string
  price: number | null
  changePct: number | null
  quoteAt: string | null
  fiscalEnd: string | null
  filingUrl: string | null
  revenue: number | null
  revenueYoYPct: number | null
  grossMarginPct: number | null
  operatingMarginPct: number | null
  netMarginPct: number | null
  fcf: number | null
  fcfMarginPct: number | null
  marketCap: number | null
  pe: number | null
  ps: number | null
  pfcf: number | null
  fcfYieldPct: number | null
  recentEventCount: number
  latestFilingForm: string | null
  latestFilingAt: string | null
  latestEventId: string | null
}

export type ScreenerSnapshot = {
  asOf: string
  sources: { quotes: string; fundamentals: string; events: string }
  warming: boolean
  coverage: {
    total: number
    quotes: number
    fundamentals: number
    events: number
  }
  stocks: ScreenerStockRow[]
}

export type ScreenerCoinRow = {
  id: Asset
  symbol: string
  name: string
  price: number
  change24h: number | null
  change7d: number | null
  updatedAt: string
}

export type ScreenerPresetId =
  'high_margin' | 'value_fcf' | 'growth' | 'catalysts' | 'movers' | 'crypto_radar'

export const screenerPresets: { id: ScreenerPresetId; label: string; description: string }[] = [
  {
    id: 'high_margin',
    label: 'High Margin',
    description: 'US stocks with gross margin ≥ 50% and positive YoY revenue growth',
  },
  {
    id: 'value_fcf',
    label: 'Value & FCF',
    description: 'Positive free cash flow with FCF yield ≥ 3% or trailing P/E ≤ 25×',
  },
  {
    id: 'growth',
    label: 'Growth',
    description: 'Audited annual revenue growth ≥ 10% YoY',
  },
  {
    id: 'catalysts',
    label: 'SEC Catalysts',
    description: 'Companies with recent canonical SEC EDGAR filings',
  },
  {
    id: 'movers',
    label: 'US Movers',
    description: 'Fresh US stock quotes ranked by absolute session move',
  },
  {
    id: 'crypto_radar',
    label: 'Crypto Radar',
    description: 'Fresh 50-coin universe ranked by 7-day trend or 24h move',
  },
]

export type StockSortKey =
  'default' | 'revenueYoYPct' | 'grossMarginPct' | 'fcfYieldPct' | 'pe' | 'changePct'

export type StockFilter = {
  positiveFcfOnly: boolean
  maxPe: number | null
  minGrossMarginPct: number | null
  minRevGrowthPct: number | null
  hasRecentFiling: boolean
  sortBy: StockSortKey
}

export const defaultStockFilter: StockFilter = {
  positiveFcfOnly: false,
  maxPe: null,
  minGrossMarginPct: null,
  minRevGrowthPct: null,
  hasRecentFiling: false,
  sortBy: 'default',
}

export type ScreenerCandidatePayload = {
  symbol: string
  name: string
  assetKind: 'USD' | 'coin'
  price: string
  changePct?: string
  metrics: { label: string; value: string }[]
  asOf?: string
  url?: string
}

export type ScreenerLeader = {
  symbol: string
  metricHighlight: string
  rationale: string
  citationId: string
}

export type ScreenerBriefResponse = {
  runId: string
  asOf: string
  engine: 'gemini' | 'openai' | 'deterministic'
  model: string
  cached: boolean
  latencyMs: number
  sourceSetHash: string
  screenTitle: string
  candidateCount: number
  headline: string
  leaders: ScreenerLeader[]
  tradeoffs: string[]
  watchNext: string[]
  citations: Citation[]
  disclaimer: string
}

const optNum = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null
const optStr = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const secUrl = (v: unknown): string | null =>
  typeof v === 'string' && /^https:\/\/www\.sec\.gov\/Archives\//.test(v) ? v : null

export function parseScreenerSnapshot(raw: unknown): ScreenerSnapshot {
  const s = raw as ScreenerSnapshot
  if (!s || typeof s.asOf !== 'string' || !Array.isArray(s.stocks) || !s.coverage) {
    throw new Error('Invalid screener snapshot')
  }
  const stocks: ScreenerStockRow[] = s.stocks.flatMap((item) => {
    const r = item as ScreenerStockRow
    if (
      !r ||
      typeof r.symbol !== 'string' ||
      !Object.hasOwn(catalog.USD, r.symbol) ||
      typeof r.company !== 'string'
    )
      return []
    return [
      {
        symbol: r.symbol,
        company: r.company,
        price: optNum(r.price),
        changePct: optNum(r.changePct),
        quoteAt: optStr(r.quoteAt),
        fiscalEnd: optStr(r.fiscalEnd),
        filingUrl: secUrl(r.filingUrl),
        revenue: optNum(r.revenue),
        revenueYoYPct: optNum(r.revenueYoYPct),
        grossMarginPct: optNum(r.grossMarginPct),
        operatingMarginPct: optNum(r.operatingMarginPct),
        netMarginPct: optNum(r.netMarginPct),
        fcf: optNum(r.fcf),
        fcfMarginPct: optNum(r.fcfMarginPct),
        marketCap: optNum(r.marketCap),
        pe: optNum(r.pe),
        ps: optNum(r.ps),
        pfcf: optNum(r.pfcf),
        fcfYieldPct: optNum(r.fcfYieldPct),
        recentEventCount:
          Number.isInteger(r.recentEventCount) && r.recentEventCount >= 0 ? r.recentEventCount : 0,
        latestFilingForm: optStr(r.latestFilingForm),
        latestFilingAt: optStr(r.latestFilingAt),
        latestEventId:
          typeof r.latestEventId === 'string' && /^\d{10}-\d\d-\d{6}$/.test(r.latestEventId)
            ? r.latestEventId
            : null,
      },
    ]
  })
  return {
    asOf: s.asOf,
    sources: {
      quotes: typeof s.sources?.quotes === 'string' ? s.sources.quotes : 'Finnhub',
      fundamentals:
        typeof s.sources?.fundamentals === 'string' ? s.sources.fundamentals : 'SEC EDGAR',
      events: typeof s.sources?.events === 'string' ? s.sources.events : 'SEC EDGAR',
    },
    warming: Boolean(s.warming),
    coverage: {
      total: Number.isInteger(s.coverage.total) ? s.coverage.total : stocks.length,
      quotes: Number.isInteger(s.coverage.quotes) ? s.coverage.quotes : 0,
      fundamentals: Number.isInteger(s.coverage.fundamentals) ? s.coverage.fundamentals : 0,
      events: Number.isInteger(s.coverage.events) ? s.coverage.events : 0,
    },
    stocks,
  }
}

export function parseScreenerBrief(raw: unknown): ScreenerBriefResponse {
  const b = raw as ScreenerBriefResponse
  if (
    !b ||
    typeof b.runId !== 'string' ||
    typeof b.headline !== 'string' ||
    !['gemini', 'openai', 'deterministic'].includes(b.engine) ||
    typeof b.model !== 'string'
  ) {
    throw new Error('Invalid screener brief')
  }
  const citations: Citation[] = Array.isArray(b.citations)
    ? b.citations.flatMap((c) => {
        const cite = c as Citation
        if (
          !cite ||
          typeof cite.id !== 'string' ||
          typeof cite.label !== 'string' ||
          typeof cite.source !== 'string' ||
          typeof cite.asOf !== 'string'
        )
          return []
        return [
          {
            id: cite.id,
            label: cite.label,
            source: cite.source,
            asOf: cite.asOf,
            ...(typeof cite.url === 'string' && /^https:\/\/[^\s]+$/.test(cite.url)
              ? { url: cite.url }
              : {}),
          },
        ]
      })
    : []
  const validCiteIds = new Set(citations.map((c) => c.id))
  const leaders: ScreenerLeader[] = Array.isArray(b.leaders)
    ? b.leaders.flatMap((l) => {
        const item = l as ScreenerLeader
        if (
          !item ||
          typeof item.symbol !== 'string' ||
          typeof item.metricHighlight !== 'string' ||
          typeof item.rationale !== 'string' ||
          typeof item.citationId !== 'string' ||
          !validCiteIds.has(item.citationId)
        )
          return []
        return [item]
      })
    : []
  return {
    ...b,
    cached: Boolean(b.cached),
    leaders,
    citations,
    tradeoffs: Array.isArray(b.tradeoffs)
      ? b.tradeoffs.filter((t): t is string => typeof t === 'string')
      : [],
    watchNext: Array.isArray(b.watchNext)
      ? b.watchNext.filter((w): w is string => typeof w === 'string')
      : [],
    disclaimer:
      typeof b.disclaimer === 'string'
        ? b.disclaimer
        : 'Deterministic quantitative screen + AI candidate summary for research only.',
  }
}

export function hasCustomStockFilters(f: StockFilter): boolean {
  return (
    f.positiveFcfOnly ||
    f.maxPe !== null ||
    f.minGrossMarginPct !== null ||
    f.minRevGrowthPct !== null ||
    f.hasRecentFiling ||
    f.sortBy !== 'default'
  )
}

function cmpDesc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return b - a
}

function cmpAsc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a - b
}

export function screenStocks(
  rows: ScreenerStockRow[],
  preset: Exclude<ScreenerPresetId, 'crypto_radar'>,
  custom: StockFilter,
  nowMs: number,
): { rows: ScreenerStockRow[]; title: string; criteria: string } {
  const presetMeta = screenerPresets.find((p) => p.id === preset) ?? screenerPresets[0]
  const criteriaParts: string[] = [presetMeta.description]

  let filtered = rows.filter((row) => {
    if (preset === 'high_margin') {
      if (row.grossMarginPct === null || row.grossMarginPct < 50) return false
      if (row.revenueYoYPct !== null && row.revenueYoYPct <= 0) return false
    } else if (preset === 'value_fcf') {
      if (row.fcf === null || row.fcf <= 0) return false
      const passesYield = row.fcfYieldPct !== null && row.fcfYieldPct >= 3
      const passesPe = row.pe !== null && row.pe > 0 && row.pe <= 25
      if (!passesYield && !passesPe) return false
    } else if (preset === 'growth') {
      if (row.revenueYoYPct === null || row.revenueYoYPct < 10) return false
    } else if (preset === 'catalysts') {
      if (row.recentEventCount <= 0) return false
    } else if (preset === 'movers') {
      if (!row.quoteAt || marketStale(row.quoteAt, nowMs) || row.changePct === null) return false
    }

    if (custom.positiveFcfOnly && (row.fcf === null || row.fcf <= 0)) return false
    if (custom.maxPe !== null && (row.pe === null || row.pe <= 0 || row.pe > custom.maxPe))
      return false
    if (
      custom.minGrossMarginPct !== null &&
      (row.grossMarginPct === null || row.grossMarginPct < custom.minGrossMarginPct)
    )
      return false
    if (
      custom.minRevGrowthPct !== null &&
      (row.revenueYoYPct === null || row.revenueYoYPct < custom.minRevGrowthPct)
    )
      return false
    if (custom.hasRecentFiling && row.recentEventCount <= 0) return false
    return true
  })

  if (custom.positiveFcfOnly) criteriaParts.push('FCF > 0')
  if (custom.maxPe !== null) criteriaParts.push(`P/E ≤ ${custom.maxPe}×`)
  if (custom.minGrossMarginPct !== null)
    criteriaParts.push(`Gross Margin ≥ ${custom.minGrossMarginPct}%`)
  if (custom.minRevGrowthPct !== null) criteriaParts.push(`Rev Growth ≥ ${custom.minRevGrowthPct}%`)
  if (custom.hasRecentFiling) criteriaParts.push('Recent SEC filing')

  filtered = [...filtered].sort((a, b) => {
    if (custom.sortBy === 'revenueYoYPct')
      return cmpDesc(a.revenueYoYPct, b.revenueYoYPct) || a.symbol.localeCompare(b.symbol)
    if (custom.sortBy === 'grossMarginPct')
      return cmpDesc(a.grossMarginPct, b.grossMarginPct) || a.symbol.localeCompare(b.symbol)
    if (custom.sortBy === 'fcfYieldPct')
      return cmpDesc(a.fcfYieldPct, b.fcfYieldPct) || a.symbol.localeCompare(b.symbol)
    if (custom.sortBy === 'pe')
      return (
        cmpAsc(a.pe && a.pe > 0 ? a.pe : null, b.pe && b.pe > 0 ? b.pe : null) ||
        a.symbol.localeCompare(b.symbol)
      )
    if (custom.sortBy === 'changePct')
      return cmpDesc(a.changePct, b.changePct) || a.symbol.localeCompare(b.symbol)

    if (preset === 'high_margin') {
      return (
        cmpDesc(
          a.operatingMarginPct ?? a.grossMarginPct,
          b.operatingMarginPct ?? b.grossMarginPct,
        ) ||
        cmpDesc(a.grossMarginPct, b.grossMarginPct) ||
        a.symbol.localeCompare(b.symbol)
      )
    }
    if (preset === 'value_fcf') {
      return (
        cmpDesc(a.fcfYieldPct, b.fcfYieldPct) ||
        cmpAsc(a.pe, b.pe) ||
        a.symbol.localeCompare(b.symbol)
      )
    }
    if (preset === 'growth') {
      return cmpDesc(a.revenueYoYPct, b.revenueYoYPct) || a.symbol.localeCompare(b.symbol)
    }
    if (preset === 'catalysts') {
      return (
        (b.latestFilingAt ?? '').localeCompare(a.latestFilingAt ?? '') ||
        b.recentEventCount - a.recentEventCount ||
        a.symbol.localeCompare(b.symbol)
      )
    }
    // movers: rank by absolute fresh session move
    return (
      cmpDesc(
        a.changePct !== null ? Math.abs(a.changePct) : null,
        b.changePct !== null ? Math.abs(b.changePct) : null,
      ) || a.symbol.localeCompare(b.symbol)
    )
  })

  return {
    rows: filtered,
    title: presetMeta.label,
    criteria: criteriaParts.join(' · '),
  }
}

export function screenCoins(
  prices: Map<Asset, Quote>,
  nowMs: number,
  mode: 'momentum_7d' | 'movers_24h',
): { rows: ScreenerCoinRow[]; title: string; criteria: string } {
  const fresh: ScreenerCoinRow[] = []
  for (const [id, q] of prices.entries()) {
    if (stalePrice(q, nowMs)) continue
    const first = q.week[0]
    const last = q.week.at(-1)
    const change7d =
      q.week.length >= 2 && first > 0 && last !== undefined ? ((last - first) / first) * 100 : null
    fresh.push({
      id,
      symbol: assets[id].symbol,
      name: assets[id].name,
      price: q.price,
      change24h: q.change24h,
      change7d,
      updatedAt: q.updatedAt,
    })
  }
  const sorted = fresh.sort((a, b) => {
    if (mode === 'momentum_7d') {
      return cmpDesc(a.change7d, b.change7d) || a.symbol.localeCompare(b.symbol)
    }
    return (
      cmpDesc(
        a.change24h !== null ? Math.abs(a.change24h) : null,
        b.change24h !== null ? Math.abs(b.change24h) : null,
      ) || a.symbol.localeCompare(b.symbol)
    )
  })
  return {
    rows: sorted,
    title: mode === 'momentum_7d' ? 'Crypto 7d Momentum' : 'Crypto 24h Volatility',
    criteria:
      mode === 'momentum_7d'
        ? 'Fresh CoinGecko USD quotes ranked by 7-day percentage change'
        : 'Fresh CoinGecko USD quotes ranked by absolute 24-hour price move',
  }
}

export function buildStockCandidates(rows: ScreenerStockRow[]): ScreenerCandidatePayload[] {
  return rows.slice(0, 5).map((row) => {
    const metrics: { label: string; value: string }[] = []
    if (row.revenueYoYPct !== null)
      metrics.push({ label: 'Rev YoY', value: formatPercent(row.revenueYoYPct, true) })
    if (row.grossMarginPct !== null)
      metrics.push({ label: 'Gross Mgn', value: formatPercent(row.grossMarginPct) })
    if (row.operatingMarginPct !== null)
      metrics.push({ label: 'Op Mgn', value: formatPercent(row.operatingMarginPct) })
    if (row.fcfYieldPct !== null)
      metrics.push({ label: 'FCF Yield', value: formatPercent(row.fcfYieldPct) })
    if (row.pe !== null && row.pe > 0) metrics.push({ label: 'P/E', value: formatMultiple(row.pe) })
    if (row.revenue !== null && metrics.length < 5)
      metrics.push({ label: 'Revenue', value: formatCompactUsd(row.revenue) })
    if (row.latestFilingForm && metrics.length < 5)
      metrics.push({
        label: 'Latest SEC',
        value: `Form ${row.latestFilingForm} (${row.latestFilingAt?.slice(0, 10) ?? ''})`,
      })
    return {
      symbol: row.symbol,
      name: row.company,
      assetKind: 'USD',
      price: row.price !== null ? priceText(row.price) : 'N/A',
      changePct: row.changePct !== null ? changeText(row.changePct) : undefined,
      metrics: metrics.slice(0, 5),
      asOf: row.quoteAt ?? row.fiscalEnd ?? undefined,
      url: row.filingUrl ?? undefined,
    }
  })
}

export function buildCoinCandidates(rows: ScreenerCoinRow[]): ScreenerCandidatePayload[] {
  return rows.slice(0, 5).map((row) => ({
    symbol: row.symbol,
    name: row.name,
    assetKind: 'coin',
    price: priceText(row.price),
    changePct: row.change24h !== null ? changeText(row.change24h) : undefined,
    metrics: [
      ...(row.change7d !== null ? [{ label: '7d Move', value: changeText(row.change7d) }] : []),
      ...(row.change24h !== null ? [{ label: '24h Move', value: changeText(row.change24h) }] : []),
    ],
    asOf: row.updatedAt,
  }))
}

export async function loadScreener(
  origin: string | undefined,
  signal?: AbortSignal,
): Promise<ScreenerSnapshot> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/screener`, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error(`Screener responded ${response.status}`)
  return parseScreenerSnapshot(await response.json())
}

export async function runScreenerBrief(
  origin: string | undefined,
  body: { screenTitle: string; criteria: string; candidates: ScreenerCandidatePayload[] },
  signal?: AbortSignal,
): Promise<ScreenerBriefResponse> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/ai/screener-brief`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Screener brief responded ${response.status}`)
  return parseScreenerBrief(await response.json())
}
