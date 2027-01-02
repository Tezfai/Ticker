import { localDay } from './calendar'
import { decodeHoldings, type Holdings, type Money } from './holdings'

/** Cents in both currencies, so switching between them needs no old exchange rate. */
export type Amounts = Record<Money, bigint>
export type Point = {
  /** The phone's own date, such as 2027-01-02. */
  day: string
  value: Amounts
  /** What prices and exchange rates did since the point before. The rest came from the reader. */
  moved: Amounts
}
export type History = {
  /** The holdings behind the last point, needed to tell a price move from an edit. */
  units: Holdings
  /** When the last point was written. */
  at: number
  points: Point[]
}
export const noHistory: History = { units: {}, at: 0, points: [] }
/** About two years of opening Portfolio every day. */
export const historyLimit = 730
const pause = 15 * 60000
/** After this long, a sold holding that still has no price no longer holds up the record. */
const patience = 3 * 86400000

const sameUnits = (a: Holdings, b: Holdings) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(a).every((id) => Object.hasOwn(b, id) && a[id] === b[id])
const both = (make: (money: Money) => bigint): Amounts => ({ USD: make('USD'), CAD: make('CAD') })

/**
 * The history with today's total in it, or null when there is nothing to write. `total` values any
 * holdings at today's prices, and gives null while a price or the exchange rate is missing. Later
 * visits on one day replace that day's point. An edit counts as the reader's own change, because
 * the holdings from before it are valued at the same prices first. `settled` says that every price
 * list has arrived, so a price that is still missing isn't just on its way.
 */
export function record(
  history: History,
  holdings: Holdings,
  total: (holdings: Holdings) => Amounts | null,
  now: number,
  settled: boolean,
): History | null {
  const last = history.points.at(-1)
  const empty = !Object.keys(holdings).length
  if (empty && !last?.value.USD && !last?.value.CAD) return null
  // A phone that travels west can see yesterday again. It stays on the later day.
  const today = localDay(now)
  const day = last && last.day > today ? last.day : today
  const edited = !sameUnits(history.units, holdings)
  const waited = now - history.at >= pause || now < history.at
  if (last && last.day === day && !edited && !waited) return null
  const value = total(holdings)
  const before = total(history.units)
  const unknown = settled && now - history.at > patience
  if (!value || (!before && !unknown)) return null
  const moves = last && before ? both((m) => before[m] - last.value[m]) : both(() => 0n)
  const again = last?.day === day
  if (last && again && !edited && !moves.USD && !moves.CAD) return null
  const first = !last || (again && history.points.length === 1)
  // The first day is where the count starts, so its own moves are left out.
  const moved = first ? both(() => 0n) : both((m) => moves[m] + (again ? last.moved[m] : 0n))
  const older = again ? history.points.slice(0, -1) : history.points
  return {
    units: holdings,
    at: now,
    points: [...older, { day, value, moved }].slice(-historyLimit),
  }
}

/** How the total got from the first point to the last. The two parts add up to the change exactly. */
export function story(points: Point[], show: Money) {
  const [first, last] = [points[0], points.at(-1)]
  if (!first || !last || first === last) return null
  const change = last.value[show] - first.value[show]
  const prices = points.slice(1).reduce((sum, p) => sum + p.moved[show], 0n)
  return {
    from: first.day,
    start: first.value[show],
    end: last.value[show],
    change,
    prices,
    own: change - prices,
  }
}

/** One short line per day, in letters that the store keeps as they are, so two years stay small. */
export const encodeHistory = ({ units, at, points }: History) =>
  JSON.stringify({
    units,
    at,
    days: points
      .map(({ day, value, moved }) =>
        [day.replaceAll('-', ''), value.USD, moved.USD, value.CAD, moved.CAD].join('_'),
      )
      .join('~'),
  })

export function decodeHistory(raw: string | null): History {
  if (raw === null) return noHistory
  const { units, at, days } = JSON.parse(raw) ?? {}
  if (typeof days !== 'string' || !Number.isFinite(at)) throw new Error('Invalid history')
  const points = days
    ? days.split('~').map((row): Point => {
        const x = /^(\d{4})(\d\d)(\d\d)_(\d{1,40})_(-?\d{1,40})_(\d{1,40})_(-?\d{1,40})$/.exec(row)
        const day = x?.slice(1, 4).join('-') ?? ''
        if (!x || new Date(Date.parse(day)).toISOString().slice(0, 10) !== day)
          throw new Error('Invalid day')
        return {
          day,
          value: { USD: BigInt(x[4]), CAD: BigInt(x[6]) },
          moved: { USD: BigInt(x[5]), CAD: BigInt(x[7]) },
        }
      })
    : []
  if (points.length > historyLimit || points.some((p, i) => i && p.day <= points[i - 1].day))
    throw new Error('Invalid order')
  return { units: decodeHoldings(JSON.stringify(units ?? null)), at, points }
}

/**
 * The longer of two records. They can't be joined, because nobody knows what happened between the
 * end of one and the start of the other. On the phone that made a backup, its own is never shorter.
 */
export const longerHistory = (mine: History, file: History) =>
  file.points.length > mine.points.length ? file : mine

/** "Jan 2, 2027". */
export const dateText = (day: string) =>
  new Date(Date.parse(day)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

/**
 * The line for the chart, spaced by date so that skipped days take up room. `nearest` gives the
 * recorded point closest to each place on the line, because only those are real.
 */
export function plot(points: Point[], show: Money, most = 200) {
  const days = points.map((p) => Date.parse(p.day) / 86400000)
  const amounts = points.map((p) => Number(p.value[show]) / 100)
  const span = (days.at(-1) ?? 0) - (days[0] ?? 0)
  const count = Math.min(span + 1, most)
  const values: number[] = []
  const nearest: number[] = []
  let i = 0
  for (let k = 0; span && k < count; k++) {
    const day = days[0] + (k * span) / (count - 1)
    while (i < days.length - 2 && days[i + 1] <= day) i++
    const part = (day - days[i]) / (days[i + 1] - days[i])
    values.push(amounts[i] + (amounts[i + 1] - amounts[i]) * part)
    nearest.push(part < 0.5 ? i : i + 1)
  }
  return { values, nearest }
}
