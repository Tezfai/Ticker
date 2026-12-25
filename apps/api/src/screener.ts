import { type FeedSource, issuers } from './filings.js'
import type { AnnualStatement, ResearchSource } from './research.js'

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

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

export function computeStockScreenerRow(params: {
  symbol: string
  company: string
  quote?: { price: number; change: number | null; at: string } | null
  annual?: {
    end: string
    url: string
    history?: AnnualStatement[]
  } | null
  events?: { id: string; form: string; filedAt: string }[]
}): ScreenerStockRow {
  const { symbol, company, quote, annual, events = [] } = params
  const price = quote && positive(quote.price) ? quote.price : null
  const changePct = quote && finite(quote.change) ? quote.change : null
  const quoteAt = quote?.at ?? null

  const statements = annual?.history ?? []
  const latest = statements.at(-1)
  const prior = statements.length >= 2 ? statements[statements.length - 2] : undefined
  const m = latest?.metrics

  const revenue = m && positive(m.revenue) ? m.revenue : null
  const revenueYoYPct =
    revenue !== null && prior?.metrics && positive(prior.metrics.revenue)
      ? ((revenue - prior.metrics.revenue) / prior.metrics.revenue) * 100
      : null
  const grossMarginPct =
    revenue !== null && m && finite(m.grossProfit) ? (m.grossProfit / revenue) * 100 : null
  const operatingMarginPct =
    revenue !== null && m && finite(m.operatingIncome) ? (m.operatingIncome / revenue) * 100 : null
  const netMarginPct =
    revenue !== null && m && finite(m.netIncome) ? (m.netIncome / revenue) * 100 : null
  const fcf =
    m && finite(m.operatingCashFlow) && finite(m.capex) && m.capex >= 0
      ? m.operatingCashFlow - m.capex
      : null
  const fcfMarginPct = revenue !== null && fcf !== null ? (fcf / revenue) * 100 : null

  const marketCap =
    price !== null && m && positive(m.dilutedShares) ? price * m.dilutedShares : null
  const pe = marketCap !== null && m && positive(m.netIncome) ? marketCap / m.netIncome : null
  const ps = marketCap !== null && revenue !== null ? marketCap / revenue : null
  const pfcf = marketCap !== null && fcf !== null && fcf > 0 ? marketCap / fcf : null
  const fcfYieldPct =
    marketCap !== null && fcf !== null && marketCap > 0 ? (fcf / marketCap) * 100 : null

  const sortedEvents = [...events].sort((a, b) => b.filedAt.localeCompare(a.filedAt))
  const newestEvent = sortedEvents[0]

  return {
    symbol,
    company,
    price,
    changePct,
    quoteAt,
    fiscalEnd: latest?.end ?? annual?.end ?? null,
    filingUrl: latest?.url ?? annual?.url ?? null,
    revenue,
    revenueYoYPct,
    grossMarginPct,
    operatingMarginPct,
    netMarginPct,
    fcf,
    fcfMarginPct,
    marketCap,
    pe,
    ps,
    pfcf,
    fcfYieldPct,
    recentEventCount: sortedEvents.length,
    latestFilingForm: newestEvent?.form ?? null,
    latestFilingAt: newestEvent?.filedAt ?? null,
    latestEventId: newestEvent?.id ?? null,
  }
}

export function createScreener({
  research,
  feed,
  clock = Date.now,
}: {
  research: ResearchSource
  feed?: FeedSource
  clock?: () => number
}) {
  let warmingTask: Promise<void> | null = null
  let cachedEvents: {
    expires: number
    bySymbol: Map<string, { id: string; form: string; filedAt: string }[]>
  } | null = null
  let eventWarmTask: Promise<void> | null = null

  function triggerFundamentalWarm() {
    if (warmingTask) return
    warmingTask = (async () => {
      try {
        for (const issuer of issuers) {
          const existing = await research.cachedAnnual(issuer.symbol)
          if (existing) continue
          await research.annual(issuer.symbol).catch(() => null)
        }
      } finally {
        warmingTask = null
      }
    })()
  }

  function triggerEventWarm() {
    if (!feed || eventWarmTask) return
    eventWarmTask = (async () => {
      try {
        const result = await feed()
        const bySymbol = new Map<string, { id: string; form: string; filedAt: string }[]>()
        for (const item of result.items) {
          const list = bySymbol.get(item.symbol) ?? []
          list.push({ id: item.id, form: item.form, filedAt: item.filedAt })
          bySymbol.set(item.symbol, list)
        }
        cachedEvents = { expires: clock() + 10 * 60_000, bySymbol }
      } catch {
        // Leave event metadata empty on failure; screener still serves quotes and SEC fundamentals.
      } finally {
        eventWarmTask = null
      }
    })()
  }

  async function snapshot(options?: { waitWarm?: boolean }): Promise<ScreenerSnapshot> {
    const [usdList, annuals] = await Promise.all([
      research.list('USD').catch(() => ({ market: 'USD' as const, source: 'Finnhub', rows: [] })),
      Promise.all(issuers.map((issuer) => research.cachedAnnual(issuer.symbol))),
    ])

    const missingAnnuals = annuals.some((a) => !a)
    if (missingAnnuals) triggerFundamentalWarm()
    if (feed && (!cachedEvents || clock() >= cachedEvents.expires)) triggerEventWarm()

    if (options?.waitWarm) {
      await Promise.all([warmingTask, eventWarmTask].filter(Boolean))
      const refreshedAnnuals = await Promise.all(
        issuers.map((issuer) => research.cachedAnnual(issuer.symbol)),
      )
      return buildSnapshot(usdList.rows, refreshedAnnuals)
    }

    return buildSnapshot(usdList.rows, annuals)
  }

  function buildSnapshot(
    quoteRows: { symbol: string; price: number; change: number | null; at: string }[],
    annuals: (Awaited<ReturnType<ResearchSource['cachedAnnual']>> | null)[],
  ): ScreenerSnapshot {
    const quoteMap = new Map(quoteRows.map((row) => [row.symbol, row]))
    let quotesCount = 0
    let fundamentalsCount = 0
    let eventsCount = 0

    const stocks = issuers.map((issuer, i) => {
      const quote = quoteMap.get(issuer.symbol) ?? null
      const annual = annuals[i] ?? null
      const events = cachedEvents?.bySymbol.get(issuer.symbol) ?? []
      if (quote) quotesCount += 1
      if (annual) fundamentalsCount += 1
      if (events.length > 0) eventsCount += 1
      return computeStockScreenerRow({
        symbol: issuer.symbol,
        company: issuer.company,
        quote,
        annual,
        events,
      })
    })

    return {
      asOf: new Date(clock()).toISOString(),
      sources: {
        quotes: 'Finnhub',
        fundamentals: 'SEC EDGAR',
        events: 'SEC EDGAR',
      },
      warming: Boolean(warmingTask || eventWarmTask),
      coverage: {
        total: issuers.length,
        quotes: quotesCount,
        fundamentals: fundamentalsCount,
        events: eventsCount,
      },
      stocks,
    }
  }

  return { snapshot }
}

export type ScreenerService = ReturnType<typeof createScreener>
