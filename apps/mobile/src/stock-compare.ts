import type { Pair } from './compare'
import { changeText } from './crypto'
import { catalog, dailyChange, marketStale } from './market'
import type { ScreenerStockRow } from './screener'
import { groupOf, groups } from './sectors'
import { currentPrice, type Point, type StockDetail } from './stock'
import {
  type AnnualStatement,
  buildPresetParams,
  computeMetrics,
  extractDcfAnchor,
  fiscalYearLabel,
  formatCompactUsd,
  formatMultiple,
  formatPercent,
  runDcfScenario,
  statementFcf,
} from './valuation'

export const stockNames: Record<string, string> = { ...catalog.USD, ...catalog.CAD }
export const tickerOf = (symbol: string) => symbol.replace('.TRT', '')

/** Others in the same group, those from the same country first, because they share more figures. */
export function peersOf(symbol: string) {
  const group = groupOf(symbol)
  if (!group) return []
  const canadian = symbol.endsWith('.TRT')
  return [...(groups[group].stocks as readonly string[])]
    .filter((x) => x !== symbol)
    .sort(
      (a, b) => Number(b.endsWith('.TRT') === canadian) - Number(a.endsWith('.TRT') === canadian),
    )
}
/** Every stock that matches, with the same group on top. */
export function compareChoices(symbol: string, query: string) {
  const term = query.trim().toLowerCase()
  const peers = peersOf(symbol)
  const rest = Object.keys(stockNames).filter((x) => x !== symbol && !peers.includes(x))
  return [...peers, ...rest].filter((x) =>
    [tickerOf(x), stockNames[x]].some((text) => text.toLowerCase().includes(term)),
  )
}

/** Closes are not adjusted for splits, so a jump like this is more likely a split than a move. */
export const jumps = (values: number[]) =>
  values.some((x, i) => i > 0 && (x / values[i - 1] > 1.45 || x / values[i - 1] < 0.69))

/** Closes of the days on which both traded, as change from the first of those days. */
export function alignPrices(
  a: { name: string; history: Point[] },
  b: { name: string; history: Point[] },
): { dates: string[]; pair: Pair } | { reason: string } {
  const empty = [a, b].filter((x) => x.history.length < 2).map((x) => x.name)
  if (empty.length)
    return {
      reason: `No price history for ${empty.join(' or ')} right now. The free source allows 25 downloads a day, so try again later.`,
    }
  const other = new Map(b.history.map((x) => [x.date, x.close]))
  const days = a.history.flatMap(({ date, close }) => {
    const match = other.get(date)
    return match === undefined ? [] : [{ date, values: [close, match] as const }]
  })
  if (days.length < 2) return { reason: 'Their price histories share too few days for a chart.' }
  const closes = ([0, 1] as const).map((i) => days.map((x) => x.values[i]))
  const split = [a, b].find((_, i) => jumps(closes[i]))
  if (split)
    return {
      reason: `${split.name} jumps too far in one day here, which usually means a stock split. A chart would mislead.`,
    }
  const index = (values: number[]) => values.map((x) => (x / values[0] - 1) * 100)
  return { dates: days.map((x) => x.date), pair: [index(closes[0]), index(closes[1])] }
}

export type Measure = 'sales' | 'profit' | 'cash'
/** The fiscal years that both have, with sales as growth from the first of them. */
export function alignYears(a: AnnualStatement[], b: AnnualStatement[], measure: Measure) {
  const read = (x: AnnualStatement) => {
    const { revenue, netIncome } = x.metrics
    if (!revenue || revenue <= 0) return null
    if (measure === 'sales') return revenue
    const part = measure === 'profit' ? netIncome : statementFcf(x)
    return typeof part === 'number' ? (part / revenue) * 100 : null
  }
  const byYear = (list: AnnualStatement[]) => {
    const years = new Map<string, number>()
    for (const x of list) {
      const value = read(x)
      if (value !== null) years.set(fiscalYearLabel(x.end), value)
    }
    return years
  }
  const [first, second] = [byYear(a), byYear(b)]
  const years = [...first.keys()].filter((x) => second.has(x)).sort()
  // A missing year in between would stretch the line over it.
  if (years.length < 2 || Number(years.at(-1)) - Number(years[0]) !== years.length - 1) return null
  const pair = [first, second].map((x) => {
    const values = years.map((year) => x.get(year) ?? 0)
    return measure === 'sales' ? values.map((v) => (v / values[0] - 1) * 100) : values
  }) as Pair
  return { years, pair }
}

/** Low, middle and high case per share. Left out without free cash flow, where it would mislead. */
export function valueRange(history: AnnualStatement[], price: number | null) {
  const latest = history.at(-1)
  const anchor = latest && extractDcfAnchor(latest)
  if (anchor?.cashFlowLabel !== 'Free cash flow') return null
  const cagr = computeMetrics(history, price)?.revenueCagrPct ?? null
  const cases = (['bear', 'base', 'bull'] as const).map((preset) =>
    runDcfScenario({ ...anchor, ...buildPresetParams(preset, cagr) }, price),
  )
  const values = cases.flatMap((x) => (x ? [x.impliedPerShare] : []))
  return values.length === 3 ? values : null
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const whole = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

/** The words in the figures, for someone who does not trade. */
export const terms: [string, string][] = [
  [
    'Price to earnings',
    'What you pay for $1 of yearly profit. A high number means buyers expect growth. There is none after a loss.',
  ],
  [
    'Free cash flow',
    'Cash left after running the business and paying for equipment. Banks and some others don’t report it in a comparable way.',
  ],
  ['Gross margin', 'The part of sales left after making the product.'],
  ['Operating margin', 'The part left after running costs too.'],
  ['Profit margin', 'The part left after everything, including tax.'],
  [
    'Debts vs assets',
    'Everything it owes as a share of everything it owns. Normal levels differ a lot by business.',
  ],
]

export type FigureRow = { label: string; values: [string, string] }
/** Both columns of the table. A dash means that the company's filing lacks the figure. */
export function figureRows(a: StockDetail, b: StockDetail, now: number) {
  const sides = [a, b].map((x) => {
    const price = currentPrice(x, now)
    const history = x.annual?.history ?? []
    return {
      price,
      change:
        x.quote && !marketStale(x.quote.at, now) ? x.quote.change : dailyChange(x.history, now),
      end: history.at(-1)?.end,
      revenue: history.at(-1)?.metrics.revenue,
      m: computeMetrics(history, price),
      range: valueRange(history, price),
      currency: x.currency,
    }
  })
  type Side = (typeof sides)[number]
  const row = (label: string, read: (x: Side) => string): FigureRow => ({
    label,
    values: [read(sides[0]), read(sides[1])],
  })
  const mixed = a.currency !== b.currency
  const percent = (n: number | null | undefined) => formatPercent(n ?? null)
  const signed = (n: number | null | undefined) => formatPercent(n ?? null, true)
  // With yearly figures for one side only, there is nothing to compare them with.
  const both = Boolean(a.annual && b.annual)
  const covered = (rows: FigureRow[]) => rows.filter(({ values }) => values.some((x) => x !== '—'))
  const worth = [
    row('Company value', (x) => (x.m?.marketCap ? formatCompactUsd(x.m.marketCap) : '—')),
    row('Price to earnings', (x) => formatMultiple(x.m?.pe ?? null)),
    row('Price to free cash', (x) => formatMultiple(x.m?.pfcf ?? null)),
    row('Free cash flow yield', (x) => percent(x.m?.fcfYieldPct)),
  ]
  return {
    price: covered([
      row('Price', (x) =>
        x.price === null ? '—' : `${money.format(x.price)}${mixed ? ` ${x.currency}` : ''}`,
      ),
      row('Latest day', (x) => (x.change === null ? '—' : changeText(x.change))),
      ...(both ? worth : []),
    ]),
    business: covered(
      !both
        ? []
        : [
            row('Fiscal year ended', (x) =>
              x.end
                ? new Date(x.end).toLocaleDateString('en-US', {
                    month: 'short',
                    year: 'numeric',
                    timeZone: 'UTC',
                  })
                : '—',
            ),
            row('Sales', (x) => (x.revenue ? formatCompactUsd(x.revenue) : '—')),
            row('Sales growth, 1 year', (x) => signed(x.m?.revenueYoYPct)),
            row('Average yearly growth', (x) => signed(x.m?.revenueCagrPct)),
            row('Gross margin', (x) => percent(x.m?.grossMarginPct)),
            row('Operating margin', (x) => percent(x.m?.operatingMarginPct)),
            row('Profit margin', (x) => percent(x.m?.netMarginPct)),
            row('Free cash margin', (x) => percent(x.m?.fcfMarginPct)),
            row('Debts vs assets', (x) => percent(x.m?.liabilityToAssetsPct)),
          ],
    ),
    range: covered(
      (both ? ['Low case', 'Middle case', 'High case'] : []).map((label, i) =>
        row(label, (x) => (x.range ? whole(x.range[i]) : '—')),
      ),
    ),
  }
}

export type PeerMeasure = 'pe' | 'revenueYoYPct' | 'netMarginPct' | 'fcfYieldPct'
/** One figure across the group, highest first, with the middle value once three have it. */
export function peerRows(symbols: string[], rows: ScreenerStockRow[], measure: PeerMeasure) {
  const found = symbols.flatMap((symbol) => {
    const value = rows.find((x) => x.symbol === symbol)?.[measure]
    return typeof value === 'number' ? [{ symbol, value }] : []
  })
  found.sort((a, b) => b.value - a.value)
  const half = Math.floor(found.length / 2)
  return {
    found,
    without: symbols.filter((x) => !found.some((f) => f.symbol === x)),
    middle:
      found.length < 3
        ? null
        : found.length % 2
          ? found[half].value
          : (found[half - 1].value + found[half].value) / 2,
  }
}
