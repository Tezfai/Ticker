import { setTimeout as wait } from 'node:timers/promises'
import markets from '@ticker/catalog/markets.json' with { type: 'json' }
import { z } from 'zod'
import { issuers } from './filings.js'
import type { DailyShelf } from './shelf.js'

const minute = 60000
const day = 1440 * minute
const date = z.iso.date()
const positive = z.coerce.number().positive()
const fact = z.object({
  form: z.enum(['10-K', '10-K/A']),
  end: date,
  start: date.optional(),
  filed: date,
  val: z.number(),
  accn: z.string().regex(/^\d{10}-\d{2}-\d{6}$/),
})
type MetricKey =
  | 'assets'
  | 'liabilities'
  | 'netIncome'
  | 'revenue'
  | 'operatingCashFlow'
  | 'grossProfit'
  | 'operatingIncome'
  | 'capex'
  | 'cash'
  | 'equity'
  | 'dilutedShares'

/** Read only to work out a metric that the company does not report itself. */
type HelperKey = 'cost' | 'basicShares' | 'basicEps' | 'dilutedEps'

type MetricSpec = {
  key: MetricKey | HelperKey
  label: string
  unit: 'USD' | 'shares' | 'USD/shares'
  instant: boolean
  legacy?: boolean
  /** Best first. A company often reports its total and a part of it under different tags. */
  tags: string[]
}

const metricSpecs: MetricSpec[] = [
  { key: 'assets', label: 'Assets', unit: 'USD', instant: true, legacy: true, tags: ['Assets'] },
  {
    key: 'liabilities',
    label: 'Liabilities',
    unit: 'USD',
    instant: true,
    legacy: true,
    tags: ['Liabilities'],
  },
  {
    key: 'netIncome',
    label: 'Net income',
    unit: 'USD',
    instant: false,
    legacy: true,
    tags: ['NetIncomeLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic', 'ProfitLoss'],
  },
  {
    key: 'revenue',
    label: 'Revenue',
    unit: 'USD',
    instant: false,
    legacy: true,
    tags: [
      'Revenues',
      'RegulatedAndUnregulatedOperatingRevenue',
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'SalesRevenueNet',
    ],
  },
  {
    key: 'operatingCashFlow',
    label: 'Operating cash flow',
    unit: 'USD',
    instant: false,
    legacy: true,
    tags: ['NetCashProvidedByUsedInOperatingActivities'],
  },
  {
    key: 'grossProfit',
    label: 'Gross profit',
    unit: 'USD',
    instant: false,
    tags: ['GrossProfit'],
  },
  {
    key: 'operatingIncome',
    label: 'Operating income',
    unit: 'USD',
    instant: false,
    tags: ['OperatingIncomeLoss'],
  },
  {
    key: 'capex',
    label: 'Capital expenditures',
    unit: 'USD',
    instant: false,
    tags: [
      'PaymentsToAcquirePropertyPlantAndEquipment',
      'PaymentsToAcquireProductiveAssets',
      'PaymentsToAcquireOtherPropertyPlantAndEquipment',
    ],
  },
  {
    key: 'cash',
    label: 'Cash & equivalents',
    unit: 'USD',
    instant: true,
    tags: [
      'CashAndCashEquivalentsAtCarryingValue',
      'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents',
    ],
  },
  {
    key: 'equity',
    label: 'Stockholders equity',
    unit: 'USD',
    instant: true,
    tags: ['StockholdersEquity'],
  },
  {
    key: 'dilutedShares',
    label: 'Diluted shares',
    unit: 'shares',
    instant: false,
    tags: ['WeightedAverageNumberOfDilutedSharesOutstanding'],
  },
  {
    key: 'cost',
    label: 'Cost of revenue',
    unit: 'USD',
    instant: false,
    tags: ['CostOfRevenue', 'CostOfGoodsAndServicesSold'],
  },
  {
    key: 'basicShares',
    label: 'Basic shares',
    unit: 'shares',
    instant: false,
    tags: ['WeightedAverageNumberOfSharesOutstandingBasic'],
  },
  {
    key: 'basicEps',
    label: 'Basic EPS',
    unit: 'USD/shares',
    instant: false,
    tags: ['EarningsPerShareBasic'],
  },
  {
    key: 'dilutedEps',
    label: 'Diluted EPS',
    unit: 'USD/shares',
    instant: false,
    tags: ['EarningsPerShareDiluted'],
  },
]

export type AnnualStatement = {
  end: string
  filed: string
  form: '10-K' | '10-K/A'
  url: string
  metrics: Partial<Record<MetricKey, number>>
}

const secIndexUrl = (cik: number, accn: string) =>
  `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll('-', '')}/${accn}-index.htm`

export function annualFacts(raw: unknown, cik: number) {
  const response = z
    .object({
      cik: z.coerce.number(),
      facts: z.object({ 'us-gaap': z.record(z.string(), z.unknown()) }),
    })
    .parse(raw)
  if (response.cik !== cik) throw new Error('Issuer mismatch')
  const entries = metricSpecs.flatMap((spec) =>
    spec.tags.flatMap((name, rank) => {
      const units = z
        .object({ units: z.record(z.string(), z.array(z.unknown())) })
        .safeParse(response.facts['us-gaap'][name])
      if (!units.success) return []
      const bucket = units.data.units[spec.unit]
      if (!Array.isArray(bucket)) return []
      return bucket.flatMap((value) => {
        const parsed = fact.safeParse(value)
        if (!parsed.success) return []
        const item = parsed.data
        if (spec.instant) {
          if (item.start) return []
        } else {
          if (!item.start) return []
          const duration = (Date.parse(item.end) - Date.parse(item.start)) / day
          if (duration < 350 || duration > 375) return []
        }
        return [{ key: spec.key, rank, legacy: Boolean(spec.legacy), ...item }]
      })
    }),
  )
  /** The best tag with one value. A tag that contradicts itself within a filing is skipped. */
  const pick = (list: typeof entries) => {
    const values = (rank: number) => new Set(list.filter((e) => e.rank === rank).map((e) => e.val))
    const ranks = [...new Set(list.map((e) => e.rank))].sort((a, b) => a - b)
    const best = ranks.find((rank) => values(rank).size === 1)
    return best === undefined ? undefined : [...values(best)][0]
  }
  const legacyEntries = entries.filter((e) => e.legacy)
  const latest = legacyEntries.sort(
    (a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed),
  )[0]
  if (!latest) return null
  const rows = metricSpecs
    .filter((spec) => spec.legacy)
    .flatMap((spec) => {
      const value = pick(
        legacyEntries.filter(
          (e) => e.key === spec.key && e.end === latest.end && e.accn === latest.accn,
        ),
      )
      return value === undefined ? [] : [{ label: spec.label, value }]
    })
  if (!rows.length) return null

  // Build up to 5 distinct annual fiscal periods in chronological order.
  const ends = [...new Set(entries.map((e) => e.end))]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 5)
    .reverse()

  const history: AnnualStatement[] = ends.flatMap((end) => {
    const forEnd = entries
      .filter((e) => e.end === end)
      .sort((a, b) => b.filed.localeCompare(a.filed) || b.accn.localeCompare(a.accn))
    const rep = forEnd[0]
    if (!rep) return []
    const found: Partial<Record<MetricKey | HelperKey, number>> = {}
    for (const spec of metricSpecs) {
      const keyEntries = forEnd.filter((e) => e.key === spec.key)
      if (!keyEntries.length) continue
      const newestAccn = keyEntries[0].accn
      const value = pick(keyEntries.filter((e) => e.accn === newestAccn))
      if (value !== undefined) found[spec.key] = value
    }
    const { cost, basicShares, basicEps, dilutedEps, ...statementMetrics } = found
    if (statementMetrics.revenue !== undefined && cost !== undefined)
      statementMetrics.grossProfit ??= statementMetrics.revenue - cost
    // Equal earnings per share mean that nothing dilutes, so both share counts are the same.
    if (basicShares !== undefined && basicEps !== undefined && basicEps === dilutedEps)
      statementMetrics.dilutedShares ??= basicShares
    return Object.keys(statementMetrics).length
      ? [
          {
            end,
            filed: rep.filed,
            form: rep.form,
            url: secIndexUrl(cik, rep.accn),
            metrics: statementMetrics,
          },
        ]
      : []
  })

  return {
    rows,
    end: latest.end,
    filed: latest.filed,
    form: latest.form,
    url: secIndexUrl(cik, latest.accn),
    history,
  }
}

const bar = z.object({
  '1. open': positive,
  '2. high': positive,
  '3. low': positive,
  '4. close': positive,
})
type Point = { date: string; close: number; open?: number; low?: number; high?: number }
export function dailyBars(raw: unknown, symbol: string): Point[] {
  const response = z
    .object({
      'Meta Data': z.object({ '2. Symbol': z.string() }),
      'Time Series (Daily)': z.record(z.string(), z.unknown()),
    })
    .parse(raw)
  if (response['Meta Data']['2. Symbol'].toUpperCase() !== symbol)
    throw new Error('Wrong instrument')
  return Object.entries(response['Time Series (Daily)'])
    .flatMap(([d, item]) => {
      const line = bar.safeParse(item)
      if (!line.success || !date.safeParse(d).success) return []
      const { '1. open': open, '2. high': high, '3. low': low, '4. close': close } = line.data
      if (low > Math.min(open, close) || high < Math.max(open, close)) return []
      return [{ date: d, open, high, low, close }]
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-100)
}
function fxSeries(raw: unknown, symbol: string): Point[] {
  const key = `FX${symbol}`
  const row = z.object({ d: date, [key]: z.object({ v: positive }) })
  return z
    .object({ observations: z.array(z.unknown()) })
    .parse(raw)
    .observations.flatMap((entry) => {
      const parsed = row.safeParse(entry)
      return parsed.success && typeof parsed.data.d === 'string'
        ? [{ date: parsed.data.d, close: (parsed.data[key] as { v: number }).v }]
        : []
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-90)
}

type Keys = { alpha?: string; finn?: string; twelve?: string; contact?: string }
export const instruments = [
  ...issuers.map((x) => x.symbol),
  ...Object.keys(markets.Canada),
  ...Object.keys(markets.FX),
]
export const boards = ['USD', 'CAD', 'FX'] as const
type Board = (typeof boards)[number]
const usQuote = z.object({
  c: z.number().positive(),
  t: z.number().positive().int(),
  dp: z.number().min(-100).nullable(),
  pc: z.number().optional().nullable(),
  o: z.number().optional().nullable(),
})

const sessionDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })
type Samples = { session: string; last: number; prices: number[] }

// The daily high and low have no event times. Plot only known chronological prices.
function sampleQuote(previous: Samples | undefined, quote: z.infer<typeof usQuote>): Samples {
  const session = sessionDate.format(quote.t * 1000)
  if (previous && previous.last > quote.t) throw new Error('Out-of-order quote')
  const prices =
    previous?.session === session
      ? previous.prices.slice(0, previous.last === quote.t ? -1 : undefined)
      : [quote.pc, quote.o].filter(
          (value): value is number => typeof value === 'number' && value > 0,
        )
  prices.push(quote.c)
  return { session, last: quote.t, prices: prices.slice(-30) }
}

export function createResearch(keys: Keys, fetcher = fetch, clock = Date.now, shelf?: DailyShelf) {
  const samples = new Map<string, Samples>()
  const cache = new Map<string, { next: number; promise: Promise<unknown> }>()
  const calls = new Map<string, number[]>()
  let alphaAt = 0
  let secAt = 0
  let finnAt = 0
  let finnResume = 0
  // Independent process budgets. Failed requests still count. Never retry a rejected call automatically.
  function spend(provider: string, perMinute: number, perDay: number) {
    const now = clock()
    const times = (calls.get(provider) ?? []).filter((t) => now - t < day)
    if (times.length >= perDay || times.filter((t) => now - t < minute).length >= perMinute)
      return false
    calls.set(provider, [...times, now])
    return true
  }
  async function read<T>(
    id: string,
    ttl: number,
    /** `again` sets a shorter wait before the next read, for an answer that is not new. */
    fn: (again: (wait: number) => void) => Promise<T>,
  ): Promise<T | null> {
    const saved = cache.get(id)
    if (saved && clock() < saved.next) return saved.promise as Promise<T | null>
    let next = clock() + ttl
    const state = {
      get next() {
        return next
      },
      promise: fn((wait) => {
        next = clock() + wait
      }).catch(() => {
        next = clock() + minute
        return null
      }),
    }
    cache.set(id, state)
    return state.promise
  }
  async function load(url: string, headers: Record<string, string> = {}) {
    const r = await fetcher(url, {
      headers,
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
      cache: 'no-store',
    })
    if (r.status === 429 && url.startsWith('https://finnhub.io/')) {
      const delay = Number(r.headers.get('retry-after'))
      finnResume = clock() + (Number.isSafeInteger(delay) && delay > 60 ? delay * 1000 : minute)
    }
    if (!r.ok) throw new Error()
    return r
  }
  const json = async (url: string, headers?: Record<string, string>) =>
    (await load(url, headers)).json()
  /** Waits for a turn with Alpha Vantage, or throws once the allowance is used up. */
  async function alpha(query: string) {
    if (!keys.alpha || !spend('alpha', 6, 25)) throw new Error()
    const start = Math.max(clock(), alphaAt)
    alphaAt = start + 1250
    await wait(Math.max(0, start - clock()))
    return load(
      `https://www.alphavantage.co/query?${query}&apikey=${encodeURIComponent(keys.alpha)}`,
    )
  }
  // Share quote reads with the detail screen. A list request never fetches US candles or filings.
  function usPrice(symbol: string) {
    return read(`quote:${symbol}`, 5 * minute, async () => {
      if (!keys.finn || clock() < finnResume || !spend('finn', 30, 5000)) throw new Error()
      const start = Math.max(clock(), finnAt)
      finnAt = start + 60
      await wait(Math.max(0, start - clock()))
      if (clock() < finnResume) throw new Error()
      const q = usQuote.parse(
        await json(`https://finnhub.io/api/v1/quote?symbol=${symbol}`, {
          'X-Finnhub-Token': keys.finn,
        }),
      )
      if (q.t * 1000 > clock() + minute) throw new Error()
      const series = sampleQuote(samples.get(symbol), q)
      samples.set(symbol, series)
      return {
        price: q.c,
        change: q.dp,
        at: new Date(q.t * 1000).toISOString(),
        trend: series.prices,
      }
    })
  }
  function secAnnual(symbol: string) {
    const issuer = issuers.find((x) => x.symbol === symbol)
    if (!issuer || !keys.contact) return Promise.resolve(null)
    return read(`facts:${symbol}`, 6 * 60 * minute, async () => {
      const facts = async (cik: number) => {
        if (!spend('sec', 30, 1500)) throw new Error()
        const start = Math.max(clock(), secAt)
        secAt = start + 500
        await wait(Math.max(0, start - clock()))
        const id = String(cik).padStart(10, '0')
        return annualFacts(
          await json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${id}.json`, {
            'User-Agent': `Ticker development ${keys.contact}`,
          }),
          cik,
        )
      }
      if (!issuer.before) return facts(issuer.cik)
      // Until its first annual report, a new registration has no yearly figures or no file at all.
      const now = await facts(issuer.cik).catch(() => null)
      return now ?? facts(issuer.before)
    })
  }
  async function cachedAnnual(symbol: string) {
    const saved = cache.get(`facts:${symbol}`)
    if (!saved || clock() >= saved.next) return null
    return (await saved.promise) as ReturnType<typeof annualFacts> | null
  }
  async function detail(symbol: string) {
    if (!instruments.includes(symbol)) throw new Error('Unsupported instrument')
    const issuer = issuers.find((x) => x.symbol === symbol)
    const fx = Object.hasOwn(markets.FX, symbol)
    const dailyTtl = Object.hasOwn(markets.Canada, symbol) ? day : 6 * 60 * minute
    const tdSymbol = fx ? `${symbol.slice(0, 3)}/CAD` : symbol
    const [history, quote, annual, reference] = await Promise.all([
      read(`daily:${symbol}`, dailyTtl, async (again) => {
        if (fx)
          return fxSeries(
            await json(`https://www.bankofcanada.ca/valet/observations/FX${symbol}/json?recent=90`),
            symbol,
          )
        const kept = shelf?.get(symbol)
        const age = kept ? clock() - kept.at : dailyTtl
        if (kept && age >= 0 && age < dailyTtl) {
          again(dailyTtl - age)
          return kept.bars
        }
        try {
          const answer = await alpha(`function=TIME_SERIES_DAILY&symbol=${symbol}`)
          const bars = dailyBars(await answer.json(), symbol)
          if (bars.length) shelf?.set(symbol, { at: clock(), bars })
          return bars
        } catch (error) {
          // Older prices keep their own dates, and the app marks them stale after seven days.
          if (!kept) throw error
          again(60 * minute)
          return kept.bars
        }
      }),
      issuer && keys.finn ? usPrice(symbol) : null,
      issuer && keys.contact ? secAnnual(symbol) : null,
      // Twelve Data Basic is non-display. Compare same-day observations internally only.
      (issuer || fx) && keys.twelve
        ? read(`check:${symbol}`, 6 * 60 * minute, async () => {
            if (!spend('twelve', 8, 800)) throw new Error()
            const data = await json(
              `https://api.twelvedata.com/time_series?interval=1day&outputsize=5&symbol=${encodeURIComponent(tdSymbol)}`,
              { Authorization: `apikey ${keys.twelve}` },
            )
            const ref = z
              .object({
                meta: z.object({ symbol: z.literal(tdSymbol) }),
                values: z.array(z.object({ datetime: date, close: positive })),
              })
              .parse(data)
            return ref.values
          })
        : null,
    ])
    const last = history?.at(-1)
    const same = reference?.find((x) => x.datetime === last?.date)
    // Withhold a grossly inconsistent series. FX daily averages and closes naturally differ.
    const disputed = !!(last && same && Math.abs(same.close / last.close - 1) > 0.1)
    return {
      symbol,
      currency: issuer ? 'USD' : 'CAD',
      history: disputed ? [] : (history ?? []),
      quote,
      annual,
      disputed,
    }
  }
  async function list(market: Board) {
    if (market === 'USD') {
      const rows = await Promise.all(
        issuers.map(async ({ symbol }) => {
          const quote = await usPrice(symbol)
          return quote && { symbol, ...quote }
        }),
      )
      return { market, source: 'Finnhub', rows: rows.filter((r) => r !== null) }
    }
    const fx = market === 'FX'
    const rows = await Promise.all(
      Object.keys(fx ? markets.FX : markets.Canada).map(async (symbol) => {
        const { history } = await detail(symbol)
        const last = history.at(-1)
        if (!last) return null
        const previous = history.at(-2)
        return {
          symbol,
          at: last.date,
          price: last.close,
          change: previous ? ((last.close - previous.close) / previous.close) * 100 : null,
          trend: history.map((p) => p.close),
        }
      }),
    )
    return {
      market,
      source: fx ? 'Bank of Canada' : 'Alpha Vantage',
      rows: rows.filter((r) => r !== null),
    }
  }
  async function cachedHistory(symbol: string): Promise<Point[] | null> {
    const saved = cache.get(`daily:${symbol}`)
    if (!saved || clock() >= saved.next) return null
    const resolved = (await saved.promise) as Point[] | null
    return Array.isArray(resolved) ? resolved : null
  }
  /** One company's report dates. Its own budget, so that quotes keep theirs. */
  async function reportDates(ticker: string, from: string, to: string): Promise<unknown> {
    if (!keys.finn || clock() < finnResume || !spend('finn-dates', 20, 200)) throw new Error()
    return json(
      `https://finnhub.io/api/v1/calendar/earnings?symbol=${ticker}&from=${from}&to=${to}`,
      { 'X-Finnhub-Token': keys.finn },
    )
  }
  /** Every company's next report date as CSV, for one of the 25 daily calls. */
  const reportList = async () => (await alpha('function=EARNINGS_CALENDAR&horizon=3month')).text()
  return Object.assign(detail, {
    list,
    cachedHistory,
    annual: secAnnual,
    cachedAnnual,
    reportDates,
    reportList,
  })
}
export type ResearchSource = ReturnType<typeof createResearch>
