import {
  allocation,
  currencyOf,
  kindNames,
  kindOf,
  type Line,
  labelOf,
  type Money,
  shareText,
} from './holdings'
import type { ScreenerStockRow } from './screener'
import { groupOf, groups, isTech } from './sectors'

export type Split = 'type' | 'group' | 'currency'
const currencyNames: Record<Money, string> = { USD: 'US dollars', CAD: 'Canadian dollars' }

function part(id: string, split: Split) {
  if (split === 'currency') return currencyNames[currencyOf(id)]
  const kind = kindOf(id) ?? 'coin'
  if (split === 'type' || kind === 'coin') return kindNames[kind]
  const group = groupOf(id)
  return group ? groups[group].name : 'Other stocks'
}
/** Shares of the whole by one property, largest first. They add up to exactly 100%. */
export function splitBy(lines: Line[], split: Split) {
  const sums = new Map<string, bigint>()
  for (const { id, cents } of lines) {
    const name = part(id, split)
    sums.set(name, (sums.get(name) ?? 0n) + cents)
  }
  return allocation([...sums].map(([name, cents]) => ({ name, cents })))
}

/** Plain facts about how much rests on a few holdings. They describe and never advise. */
export function concentration(lines: Line[]) {
  const [top] = lines
  if (!top) return []
  const { name } = labelOf(top.id)
  if (lines.length === 1)
    return [`${name} is your only holding, so your total moves exactly as it does.`]
  const facts = [
    `${name} is ${shareText(top.tenths, top.cents)} of the total. If it alone fell 20%, the total would fall ${(top.tenths / 50).toFixed(1)}%.`,
  ]
  if (lines.length > 3) {
    const three = lines.slice(0, 3).reduce((sum, x) => sum + x.tenths, 0)
    facts.push(
      `Your three largest holdings are ${shareText(three)} of the total, out of ${lines.length}.`,
    )
  }
  return facts
}

export type ShockKey = 'all' | 'coin' | 'USD' | 'CAD' | 'tech' | 'top' | 'dollar'
export type Shock = { key: ShockKey; chip: string; subject: string; start: number }

/** What-if choices that would change something in this portfolio. */
export function shocksFor(lines: Line[], show: Money): Shock[] {
  const has = (test: (id: string) => boolean) => lines.some(({ id }) => test(id))
  const kinds = new Set(lines.map(({ id }) => kindOf(id)))
  const top = lines[0] && labelOf(lines[0].id)
  const list: (Shock | false)[] = [
    kinds.has('coin') && { key: 'coin', chip: 'Coins', subject: 'All your coins', start: -25 },
    kinds.has('USD') && {
      key: 'USD',
      chip: 'US stocks',
      subject: 'All your US stocks',
      start: -15,
    },
    kinds.has('CAD') && {
      key: 'CAD',
      chip: 'Canadian stocks',
      subject: 'All your Canadian stocks',
      start: -15,
    },
    has(isTech) &&
      has((id) => !isTech(id)) && {
        key: 'tech',
        chip: 'Tech stocks',
        subject: 'Your chip, big tech and software stocks',
        start: -15,
      },
    lines.length > 1 && { key: 'top', chip: top.symbol, subject: top.name, start: -50 },
    kinds.size > 1 && { key: 'all', chip: 'Everything', subject: 'Every price', start: -20 },
    has((id) => currencyOf(id) !== show) && {
      key: 'dollar',
      chip: 'US dollar',
      subject: 'The US dollar',
      start: 5,
    },
  ]
  return list.filter((x) => x !== false)
}

/** Steps of 5 from −90% to +100%, without a pointless 0%. */
export function nextStep(pct: number, by: 5 | -5) {
  const next = pct + by === 0 ? by : pct + by
  return next < -90 || next > 100 ? null : next
}

export function shockText({ key, subject }: Shock, pct: number) {
  const move = `${pct < 0 ? 'falls' : 'rises'} ${Math.abs(pct)}%`
  if (key === 'dollar') return `${subject} ${move} against the Canadian dollar`
  const plural = key === 'coin' || key === 'USD' || key === 'CAD' || key === 'tech'
  return `${subject} ${plural ? move.replace('falls', 'fall').replace('rises', 'rise') : move}`
}

/** Moves the chosen prices once and leaves the rest alone. Arithmetic, not a forecast. */
export function applyShock(lines: Line[], key: ShockKey, pct: number, show: Money) {
  const factor = (id: string) => {
    if (key === 'dollar') {
      if (currencyOf(id) === show) return 1
      // A stronger US dollar makes US prices worth more in Canada and Canadian ones less in the US.
      return show === 'CAD' ? 1 + pct / 100 : 1 / (1 + pct / 100)
    }
    const hit =
      key === 'all' ||
      (key === 'top' && id === lines[0]?.id) ||
      (key === 'tech' && isTech(id)) ||
      key === kindOf(id)
    return hit ? 1 + pct / 100 : 1
  }
  const total = lines.reduce((sum, x) => sum + Number(x.cents), 0)
  const moves = lines
    .map(({ id, cents }) => ({ id, cents: Number(cents) * (factor(id) - 1) }))
    .filter((x) => x.cents !== 0)
    .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
  const change = moves.reduce((sum, x) => sum + x.cents, 0)
  return { moves, change, after: total + change, pct: total ? (change / total) * 100 : 0 }
}

/** Yearly profit for each dollar of market value. Negative for a loss. */
function earningsYield(row: ScreenerStockRow) {
  if (row.pe !== null && row.pe > 0) return 1 / row.pe
  if (row.marketCap === null || row.marketCap <= 0) return null
  if (row.revenue === null || row.netMarginPct === null) return null
  return (row.revenue * row.netMarginPct) / 100 / row.marketCap
}

/**
 * Price to earnings and free cash flow yield of the US stocks as one basket. Averaging P/E ratios
 * directly would overstate them and drop companies with a loss, so this adds up the profits.
 */
export function basket(lines: Line[], rows: ScreenerStockRow[]) {
  const held = lines.flatMap(({ id, cents }) => {
    const row = rows.find((r) => r.symbol === id)
    return kindOf(id) === 'USD' ? [{ id, value: Number(cents), row }] : []
  })
  const measure = (read: (row: ScreenerStockRow) => number | null) => {
    let value = 0
    let earned = 0
    const without: string[] = []
    for (const x of held) {
      const rate = x.row ? read(x.row) : null
      if (rate === null || !Number.isFinite(rate)) without.push(x.id)
      else {
        value += x.value
        earned += x.value * rate
      }
    }
    return { yield: value > 0 ? earned / value : null, without }
  }
  const earnings = measure(earningsYield)
  const cash = measure((r) => (r.fcfYieldPct === null ? null : r.fcfYieldPct / 100))
  return {
    count: held.length,
    pe: earnings.yield !== null && earnings.yield > 0 ? 1 / earnings.yield : null,
    losing: earnings.yield !== null && earnings.yield <= 0,
    peWithout: earnings.without,
    fcfYieldPct: cash.yield === null ? null : cash.yield * 100,
    fcfWithout: cash.without,
  }
}

/** The newest SEC filing of each US stock held, newest first. */
export const heldFilings = (lines: { id: string }[], rows: ScreenerStockRow[]) =>
  rows
    .flatMap(
      ({ symbol, company, latestFilingForm: form, latestFilingAt: at, latestEventId: id }) =>
        form && at && id && lines.some((x) => x.id === symbol)
          ? [{ symbol, company, form, at, id }]
          : [],
    )
    .sort((a, b) => b.at.localeCompare(a.at))
