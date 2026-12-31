import { localDay } from './calendar'
import { buildMarketLine } from './chart'
import type { Disclosure } from './community'
import type { Filing } from './feed'
import type { Point, StockDetail } from './stock'
import { currentPrice } from './stock'
import { figureRows, jumps, stockNames, terms, tickerOf } from './stock-compare'
import {
  directionLabels,
  horizonLabels,
  latestVersion,
  outcomeLabels,
  type Thesis,
  type ThesisDirection,
  unrealizedReturnPct,
} from './theses'
import {
  buildPresetParams,
  computeMetrics,
  fiscalYearLabel,
  formatCompactUsd,
  missingFigures,
  statementFcf,
} from './valuation'

export type MemoBlock = {
  title: string
  lines?: string[]
  chart?: Point[]
  /** The first column is a label. */
  table?: { head: string[]; rows: string[][] }
  note?: string
}
/** One source for the preview, the PDF and the text version, so that they always agree. */
export type Memo = { title: string; made: string; blocks: MemoBlock[]; foot: string }

export type MemoInput = {
  detail: StockDetail
  now: number
  /** `null` when the list of filings didn't load. */
  filings: Filing[] | null
  results?: { from: string; to: string; sources: string[] }
  thesis?: Thesis
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
/** A calendar day stays as it is. A moment becomes the reader's own day. */
const dateText = (at: string) =>
  dateFormat.format(Date.parse(at.length > 10 ? localDay(Date.parse(at)) : at))

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money = (n: number, currency: string) =>
  `${dollars.format(n)}${currency === 'USD' ? '' : ` ${currency}`}`
const compact = (n: number | null | undefined) =>
  typeof n === 'number' && Number.isFinite(n) ? formatCompactUsd(n) : '—'

/** "risen 4.1%", for a sentence with "has". */
const moved = (pct: number) =>
  Math.abs(pct) < 0.05
    ? 'hardly moved'
    : `${pct > 0 ? 'risen' : 'fallen'} ${Math.abs(pct).toFixed(1)}%`

const expectations: Record<ThesisDirection, string> = {
  bullish: 'the price to rise',
  bearish: 'the price to fall',
  neutral: 'the price to stay about where it is',
}
const positions: Record<Disclosure, string> = {
  undisclosed: '',
  long: 'I own it.',
  short: 'I gain if the price falls.',
  none: 'I don’t own it.',
}

/** The newest open thesis about a stock, or else the newest finished one. */
export function memoThesis(items: Thesis[], symbol: string) {
  const own = items
    .filter((x) => x.assetKind !== 'coin' && x.assetId === symbol && !x.hidden)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return own.find((x) => !x.resolution) ?? own[0]
}

function thesisBlock(thesis: Thesis, price: number | null): MemoBlock {
  const { summary, catalysts, invalidation, targetPrice } = latestVersion(thesis)
  const { currency, direction, resolution } = thesis
  const since = resolution ? null : unrealizedReturnPct(thesis, price)
  return {
    title: 'My view',
    lines: [
      summary,
      `${directionLabels[direction]}: I expect ${expectations[direction]} over ${horizonLabels[thesis.horizon]}.${targetPrice ? ` My target is ${money(targetPrice, currency)}.` : ''}`,
      catalysts && `What could move it: ${catalysts}`,
      `What would prove me wrong: ${invalidation}`,
      `I wrote this on ${dateText(thesis.createdAt)}, when one share cost ${money(thesis.entryPrice, currency)}.${since === null ? '' : ` The price has ${moved(since)} since.`}`,
      resolution
        ? `How it ended on ${dateText(resolution.resolvedAt)}: ${outcomeLabels[resolution.outcome]}. ${resolution.reason}`
        : '',
      positions[thesis.disclosure],
    ].filter(Boolean),
    note: 'This part is an opinion. The rest of this memo is facts and arithmetic.',
  }
}

export function buildMemo({ detail, now, filings, results, thesis }: MemoInput): Memo {
  const { symbol, currency, quote, history: closes, annual } = detail
  const name = stockNames[symbol] ?? tickerOf(symbol)
  const price = currentPrice(detail, now)
  const live = quote && price === quote.price ? quote : null
  const last = closes.at(-1)
  const priceDay = live ? live.at : last?.date
  const years = annual?.history ?? []
  const latest = years.at(-1)
  const m = computeMetrics(years, price)
  const profit = latest?.metrics.netIncome
  const { price: worth, business, range } = figureRows(detail, detail, now)
  // Both columns hold this company. The price and its day are already in the first lines.
  const single = (rows: typeof worth) => rows.map(({ label, values }) => [label, values[0]])
  const figures = [
    ...single(worth).filter(([label]) => label !== 'Price' && label !== 'Latest day'),
    ...single(business).filter(([label]) => label !== 'Fiscal year ended' && label !== 'Sales'),
  ]
  const split = jumps(closes.map((x) => x.close))
  const chart = closes.length > 1 && !split ? closes : undefined
  const change = chart ? (chart[chart.length - 1].close / chart[0].close - 1) * 100 : null
  // Two reports of one kind on one day would read as a mistake.
  const listed = new Map(
    (filings ?? []).map((x) => {
      const row = [`${x.title} (${x.form})`, dateText(x.filedAt)]
      return [row.join(), row] as const
    }),
  )
  const upcoming = results
    ? `The next results are expected ${results.from === results.to ? 'on' : 'between'} ${results.from === results.to ? dateText(results.from) : `${dateText(results.from)} and ${dateText(results.to)}`}. The company may choose another day.`
    : ''

  const blocks: (MemoBlock | false | undefined)[] = [
    {
      title: 'In short',
      lines: [
        price !== null && priceDay
          ? `One share cost ${money(price, currency)} on ${dateText(priceDay)}.${change === null || !chart ? '' : ` The closing price has ${moved(change)} since ${dateText(chart[0].date)}.`}`
          : 'There was no recent price when this memo was made.',
        latest?.metrics.revenue
          ? `The company brought in ${compact(latest.metrics.revenue)} in the fiscal year that ended on ${dateText(latest.end)}${typeof m?.revenueYoYPct === 'number' ? `. Its sales had ${moved(m.revenueYoYPct)} from the year before` : ''}.`
          : '',
        typeof profit === 'number'
          ? profit > 0
            ? `It made a profit of ${compact(profit)} that year.${m?.marketCap && m.pe ? ` At this share price the whole company is worth ${compact(m.marketCap)}, or ${m.pe.toFixed(1)} times that profit.` : ''}`
            : `It lost ${compact(Math.abs(profit))} that year.`
          : '',
        upcoming,
      ].filter(Boolean),
    },
    thesis && thesisBlock(thesis, price),
    {
      title: 'Price',
      chart,
      lines: [
        chart
          ? `Closing prices from ${dateText(chart[0].date)} to ${dateText(chart[chart.length - 1].date)}. The lowest was ${money(Math.min(...chart.map((x) => x.close)), currency)} and the highest ${money(Math.max(...chart.map((x) => x.close)), currency)}. The dotted line is the first price. Dividends aren’t counted.`
          : detail.disputed
            ? 'The chart is left out, because the sources disagree about the prices.'
            : split
              ? 'The chart is left out. The price jumps too far in one day, which usually means a stock split.'
              : 'The price history wasn’t available when this memo was made.',
      ],
    },
    years.length > 0 && {
      title: 'The business, year by year',
      table: {
        head: ['Fiscal year', 'Sales', 'Profit', 'Free cash'],
        rows: years.map((x) => [
          fiscalYearLabel(x.end),
          compact(x.metrics.revenue),
          compact(x.metrics.netIncome),
          compact(statementFcf(x)),
        ]),
      },
      note: 'Free cash is what is left after running the business and paying for equipment. A dash means that Ticker found no figure in the filing.',
    },
    figures.length > 0 && {
      title: 'Key figures',
      table: { head: ['', 'Latest'], rows: figures },
      note: 'From the last yearly report and the price above. A higher or lower number isn’t better by itself.',
    },
    range.length > 0 && {
      title: 'Value per share in three what-if cases',
      table: {
        head: ['', 'Cash grows', 'Value'],
        rows: single(range).map(([label, value], i) => {
          const growth = buildPresetParams(
            (['bear', 'base', 'bull'] as const)[i],
            m?.revenueCagrPct ?? null,
          ).growthRatePct
          return [label, `${growth < 0 ? '−' : ''}${Math.abs(growth)}% a year`, value]
        }),
      },
      note: 'Arithmetic, not a price target. It assumes that free cash grows at this rate for five years, then values the company with fixed assumptions. Small changes to them move the result a lot.',
    },
    listed.size > 0 && {
      title: 'Latest official filings',
      table: { head: ['', 'Filed'], rows: [...listed.values()].slice(0, 5) },
    },
  ]

  const present = new Set(figures.map(([label]) => label))
  const words = terms.filter(
    ([term]) =>
      present.has(term) || (term === 'Free cash flow' && present.has('Price to free cash')),
  )
  const gaps = [
    !annual
      ? currency === 'CAD'
        ? 'Sales, profit and official filings. Ticker reads those from the US regulator, so it has none for Canadian stocks. Look on sedarplus.ca.'
        : 'Sales and profit. They weren’t available when this memo was made.'
      : latest && missingFigures(latest),
    currency === 'USD' && !filings ? 'Recent filings. The list didn’t load.' : '',
    filings && !listed.size ? 'Recent filings. There were none in the last 120 days.' : '',
    !results ? 'The date of the next results. No source gave one.' : '',
    'News, the quality of the people in charge, and competitors.',
  ].filter((x): x is string => !!x)

  return {
    title: `${name} (${tickerOf(symbol)})`,
    made: `Memo from ${dateText(localDay(now))}`,
    blocks: [
      ...blocks.filter((x): x is MemoBlock => !!x),
      ...(words.length
        ? [{ title: 'What these words mean', lines: words.map(([a, b]) => `${a}: ${b}`) }]
        : []),
      { title: 'What this memo leaves out', lines: gaps },
      {
        title: 'Sources',
        lines: [
          live ? `Price: Finnhub, ${dateText(live.at)}.` : '',
          closes.length
            ? `Closing prices: Alpha Vantage, up to ${dateText(last?.date ?? '')}.`
            : '',
          latest
            ? `Yearly figures: ${latest.form} report to the SEC, filed on ${dateText(latest.filed)}. ${latest.url}`
            : '',
          filings?.length ? 'Filings: SEC EDGAR.' : '',
          results ? `Results date: ${results.sources.join(' and ')}, an estimate.` : '',
        ].filter(Boolean),
      },
    ],
    foot: 'Made with Ticker. This isn’t advice. For personal use: check the price providers’ terms before publishing it.',
  }
}

/** For a message or a note. */
export function memoText({ title, made, blocks, foot }: Memo) {
  const part = ({ title, lines = [], table, note }: MemoBlock) => [
    title.toUpperCase(),
    ...lines,
    ...(table?.rows ?? []).map(([label, ...cells]) =>
      cells.length > 1
        ? `${label}: ${cells.map((x, i) => `${table?.head[i + 1].toLowerCase()} ${x}`).join(', ')}`
        : `${label}: ${cells[0]}`,
    ),
    ...(note ? [note] : []),
  ]
  return [[title, made], ...blocks.map(part), [foot]].map((x) => x.join('\n')).join('\n\n')
}

const escapes: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => escapes[c])

function chartHtml(points: Point[]) {
  const size = { width: 520, height: 130 }
  const line = buildMarketLine(
    points.map((x) => x.close),
    size,
  )
  if (!line) return ''
  const ends = [points[0], points[points.length - 1]].map((x) => `<span>${dateText(x.date)}</span>`)
  return `<svg viewBox="0 0 ${size.width} ${size.height}"><path d="M0 ${line.firstY.toFixed(1)}H${size.width}" stroke="#9aa0a6" stroke-dasharray="2 4"/><path d="${line.linePath}" fill="none" stroke="#0b6b57" stroke-width="1.6" stroke-linejoin="round"/></svg><div class="ends">${ends.join('')}</div>`
}

/**
 * A page for the phone's PDF printer. It runs with scripts enabled, so all text is escaped:
 * filing titles come from outside and a thesis can hold anything.
 */
export function memoHtml({ title, made, blocks, foot }: Memo) {
  const table = ({ head, rows }: NonNullable<MemoBlock['table']>) => {
    const row = (tag: string, cells: string[]) =>
      `<tr>${cells.map((x) => `<${tag}>${esc(x)}</${tag}>`).join('')}</tr>`
    // With one number column, the section title already says what it is.
    const top = head.length > 2 ? row('th', head) : ''
    return `<table>${top}${rows.map((x) => row('td', x)).join('')}</table>`
  }
  const part = (x: MemoBlock) =>
    `<section><h2>${esc(x.title)}</h2>${x.chart ? chartHtml(x.chart) : ''}${(x.lines ?? []).map((line) => `<p>${esc(line)}</p>`).join('')}${x.table ? table(x.table) : ''}${x.note ? `<p class="note">${esc(x.note)}</p>` : ''}</section>`
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>
@page{size:letter;margin:${pageMargin}px}
*{box-sizing:border-box}
body{margin:0;color:#15171c;font:11px/1.45 -apple-system,Roboto,"Segoe UI",sans-serif;-webkit-text-size-adjust:100%}
h1{font-size:25px;letter-spacing:-.6px;line-height:1.2;margin:0}
h2{font-size:14px;letter-spacing:-.2px;margin:0 0 5px}
p{margin:0 0 3px;white-space:pre-line;overflow-wrap:anywhere}
header{border-bottom:2px solid #0b6b57;padding-bottom:10px}
header p,.note,.ends,footer{color:#5f6368}
.note,.ends,footer{font-size:9.5px}
section{margin-top:13px;break-inside:avoid}
svg{display:block;width:100%}
.ends{display:flex;justify-content:space-between;margin:2px 0 5px}
table{width:100%;border-collapse:collapse;margin-bottom:5px;font-variant-numeric:tabular-nums}
th,td{padding:2.5px 0 2.5px 12px;text-align:right;border-bottom:1px solid #e3e5e8;vertical-align:top}
th{color:#5f6368;font-size:9.5px;font-weight:500}
th:first-child,td:first-child{text-align:left;padding-left:0}
footer{margin-top:18px;border-top:1px solid #e3e5e8;padding-top:8px}
</style></head><body><header><h1>${esc(title)}</h1><p>${esc(made)}</p></header>${blocks.map(part).join('')}<footer>${esc(foot)}</footer></body></html>`
}

/** iOS takes the margin as an option and Android from the page's own style. */
export const pageMargin = 46

/** "Apple memo 2026-12-30.pdf", without characters that a phone may refuse. */
export function memoFile(symbol: string, now: number) {
  const name = (stockNames[symbol] ?? tickerOf(symbol)).replace(/[^\p{L}\p{N}&. -]/gu, '').trim()
  return `${name} memo ${localDay(now)}.pdf`
}
