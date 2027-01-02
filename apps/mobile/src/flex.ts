import {
  capital,
  curve,
  flag,
  holdTime,
  list,
  maybe,
  num,
  one,
  pct,
  type Read,
  shape,
  text,
} from './quant'

// The flex bot tests a reader's own strategy on past prices. This file holds everything that needs
// no screen: the strategy's settings and their words, saved tests, and the API's answer.

export type Side = 'above' | 'below'
export type Bar = 1 | 4 | 24
export type Condition =
  | { kind: 'move'; side: 'up' | 'down'; pct: number; hours: number }
  | { kind: 'extreme'; side: 'high' | 'low'; days: number }
  | { kind: 'average'; side: Side; days: number; pct: number }
  | { kind: 'cross'; side: Side; short: number; long: number }
  | { kind: 'rsi'; side: Side; value: number; bar: Bar }
  | { kind: 'band'; side: Side; days: number }
  | { kind: 'macd'; side: Side; bar: Bar }
  | { kind: 'streak'; side: 'up' | 'down'; days: number }
  | { kind: 'pace'; side: 'calm' | 'wild' }
  | { kind: 'funding'; side: 'shorts' | 'buyers'; pct: number }
  | { kind: 'bitcoin'; side: Side; days: number }
  | { kind: 'weekday'; day: number }
export type Kind = Condition['kind']

/** Everything that decides how a strategy trades. The API takes exactly these fields. */
export type Idea = {
  coins: string[]
  buy: Condition[]
  /** True when every buy rule is needed, false when any one is enough. */
  buyAll: boolean
  sell: Condition[]
  stopPct: number | null
  targetPct: number | null
  trailPct: number | null
  maxHours: number | null
  sizePct: number
  every: Bar
  year: number | null
}
export type Exit = 'stopPct' | 'targetPct' | 'trailPct' | 'maxHours'

const percent = (n: number) => `${n}%`
const daysLong = (n: number) => (n === 1 ? '1 day' : `${n} days`)
export const weekdays = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

type Options = { options: readonly { key: string | number; label: string }[] }
type Steps = { steps: readonly number[]; show: (n: number) => string }
export type Control = { field: string; label: string } & (Options | Steps)

const spans = [2, 3, 5, 7, 10, 14, 20, 30, 50, 100, 200]
const shorts = [2, 3, 5, 10, 20, 30, 50, 100]
const longs = [5, 10, 20, 30, 50, 100, 200]
const moves = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50]
const hours = [1, 2, 4, 6, 12, 24, 48, 72, 120, 168, 336, 720, 1440, 2160]

const above: Control = {
  field: 'side',
  label: 'Which side',
  options: [
    { key: 'above', label: 'Above' },
    { key: 'below', label: 'Below' },
  ],
}
const upDown: Control = {
  field: 'side',
  label: 'Direction',
  options: [
    { key: 'up', label: 'Up' },
    { key: 'down', label: 'Down' },
  ],
}
const bars: Control = {
  field: 'bar',
  label: 'Prices used',
  options: [
    { key: 1, label: 'Hourly' },
    { key: 4, label: '4-hour' },
    { key: 24, label: 'Daily' },
  ],
}
const length = (label = 'Length'): Control => ({
  field: 'days',
  label,
  steps: spans,
  show: daysLong,
})

/** Every building block, with the settings a reader can change and a sensible start. */
export const kinds: {
  [K in Kind]: {
    name: string
    about: string
    start: Extract<Condition, { kind: K }>
    controls: Control[]
  }
} = {
  move: {
    name: 'Price move',
    about: 'It rose or fell by a set percentage.',
    start: { kind: 'move', side: 'down', pct: 5, hours: 24 },
    controls: [
      upDown,
      { field: 'pct', label: 'At least', steps: moves, show: percent },
      { field: 'hours', label: 'Over', steps: hours, show: holdTime },
    ],
  },
  extreme: {
    name: 'New high or low',
    about: 'It passed the highest or lowest price of recent days.',
    start: { kind: 'extreme', side: 'high', days: 20 },
    controls: [
      {
        field: 'side',
        label: 'Which one',
        options: [
          { key: 'high', label: 'New high' },
          { key: 'low', label: 'New low' },
        ],
      },
      length('Looking back'),
    ],
  },
  average: {
    name: 'Price against its average',
    about: 'The usual way to tell an uptrend from a downtrend.',
    start: { kind: 'average', side: 'above', days: 50, pct: 0 },
    controls: [
      above,
      length('Average of'),
      {
        field: 'pct',
        label: 'By at least',
        steps: [0, 1, 2, 3, 5, 8, 10, 15, 20],
        show: (n) => (n ? percent(n) : 'Any amount'),
      },
    ],
  },
  cross: {
    name: 'Two averages',
    about: 'A short average above a long one is called a golden cross.',
    start: { kind: 'cross', side: 'above', short: 50, long: 200 },
    controls: [
      above,
      { field: 'short', label: 'Short average', steps: shorts, show: daysLong },
      { field: 'long', label: 'Long average', steps: longs, show: daysLong },
    ],
  },
  rsi: {
    name: 'RSI',
    about: 'A 0 to 100 score. Under 30 means it fell fast, over 70 that it rose fast.',
    start: { kind: 'rsi', side: 'below', value: 30, bar: 4 },
    controls: [
      above,
      {
        field: 'value',
        label: 'Score',
        steps: Array.from({ length: 17 }, (_, i) => 10 + i * 5),
        show: String,
      },
      bars,
    ],
  },
  band: {
    name: 'Bollinger band',
    about: 'It is unusually far from its average, going by its own ups and downs.',
    start: { kind: 'band', side: 'below', days: 20 },
    controls: [
      {
        field: 'side',
        label: 'Which band',
        options: [
          { key: 'above', label: 'Above upper' },
          { key: 'below', label: 'Below lower' },
        ],
      },
      length(),
    ],
  },
  macd: {
    name: 'MACD',
    about: 'Shows whether a move is speeding up or slowing down.',
    start: { kind: 'macd', side: 'above', bar: 24 },
    controls: [{ ...above, label: 'Against its signal line' }, bars],
  },
  streak: {
    name: 'Days in a row',
    about: 'Several higher or lower daily closes in a row.',
    start: { kind: 'streak', side: 'down', days: 3 },
    controls: [
      upDown,
      { field: 'days', label: 'In a row', steps: [2, 3, 4, 5, 6, 7, 8, 9, 10], show: daysLong },
    ],
  },
  pace: {
    name: 'Calm or wild',
    about: 'How much the price has been swinging lately.',
    start: { kind: 'pace', side: 'calm' },
    controls: [
      {
        field: 'side',
        label: 'The last week against the last 3 months',
        options: [
          { key: 'calm', label: 'Calmer' },
          { key: 'wild', label: 'Wilder' },
        ],
      },
    ],
  },
  funding: {
    name: 'Funding',
    about: 'Who pays whom to keep a futures position. It shows which side is crowded.',
    start: { kind: 'funding', side: 'shorts', pct: 0 },
    controls: [
      {
        field: 'side',
        label: 'Who pays',
        options: [
          { key: 'shorts', label: 'Short sellers' },
          { key: 'buyers', label: 'Buyers' },
        ],
      },
      {
        field: 'pct',
        label: 'At least',
        steps: [0, 0.01, 0.02, 0.03, 0.05, 0.1],
        show: (n) => (n ? `${n}% a day` : 'Any amount'),
      },
    ],
  },
  bitcoin: {
    name: 'Bitcoin’s trend',
    about: 'Most coins follow Bitcoin, so this trades with or against it.',
    start: { kind: 'bitcoin', side: 'above', days: 50 },
    controls: [above, length('Average of')],
  },
  weekday: {
    name: 'Day of the week',
    about: 'Days start at midnight UTC.',
    start: { kind: 'weekday', day: 1 },
    controls: [
      {
        field: 'day',
        label: 'Day',
        options: [1, 2, 3, 4, 5, 6, 0].map((day) => ({
          key: day,
          label: weekdays[day].slice(0, 3),
        })),
      },
    ],
  },
}

const other: Record<string, string> = {
  up: 'down',
  down: 'up',
  high: 'low',
  low: 'high',
  above: 'below',
  below: 'above',
  calm: 'wild',
  wild: 'calm',
  shorts: 'buyers',
  buyers: 'shorts',
}
/** Where a new rule starts. A selling rule starts as the opposite of the buying one. */
export function startFor(kind: Kind, part: 'buy' | 'sell'): Condition {
  const { start } = kinds[kind]
  if (part === 'buy') return start
  if (start.kind === 'weekday') return { ...start, day: 5 }
  const turned = { ...start, side: other[start.side] } as Condition
  return turned.kind === 'rsi' ? { ...turned, value: 100 - turned.value } : turned
}

/** Change one setting. The short average always stays shorter than the long one. */
export function change(c: Condition, field: string, value: string | number): Condition {
  const next = { ...c, [field]: value } as Condition
  if (next.kind !== 'cross' || next.short < next.long) return next
  return field === 'short'
    ? { ...next, long: longs.find((n) => n > next.short) ?? 200 }
    : { ...next, short: shorts.filter((n) => n < next.long).at(-1) ?? 2 }
}

/** The next value up or down a list, or undefined at its end. */
export const step = (steps: readonly number[], value: number, by: 1 | -1) =>
  by > 0 ? steps.find((n) => n > value) : steps.filter((n) => n < value).at(-1)

const barNames: Record<Bar, string> = { 1: 'hourly', 4: '4-hour', 24: 'daily' }

/** A rule in words that follow "when". */
export function say(c: Condition): string {
  switch (c.kind) {
    case 'move':
      return `the price ${c.side === 'up' ? 'rose' : 'fell'} at least ${percent(c.pct)} in ${holdTime(c.hours)}`
    case 'extreme':
      return `the price is at a new ${c.days}-day ${c.side}`
    case 'average':
      return `the price is ${c.pct ? `at least ${percent(c.pct)} ` : ''}${c.side} its ${c.days}-day average`
    case 'cross':
      return `the ${c.short}-day average is ${c.side} the ${c.long}-day average`
    case 'rsi':
      return `RSI is ${c.side} ${c.value} on ${barNames[c.bar]} prices`
    case 'band':
      return `the price is ${c.side} its ${c.days}-day Bollinger band`
    case 'macd':
      return `MACD is ${c.side} its signal line on ${barNames[c.bar]} prices`
    case 'streak':
      return `the price closed ${c.side === 'up' ? 'higher' : 'lower'} ${c.days} days in a row`
    case 'pace':
      return `the last week was ${c.side === 'calm' ? 'calmer' : 'wilder'} than the last 3 months`
    case 'funding':
      return `${c.side === 'shorts' ? 'short sellers pay buyers' : 'buyers pay short sellers'}${c.pct ? ` at least ${c.pct}% a day` : ''}`
    case 'bitcoin':
      return `Bitcoin is ${c.side} its ${c.days}-day average`
    case 'weekday':
      return `it is ${weekdays[c.day]}`
  }
}

/** The ways out that need no rule. They are checked every hour. */
export const exits: Record<
  Exit,
  { name: string; start: number; steps: readonly number[]; show: (n: number) => string }
> = {
  targetPct: {
    name: 'Take profit',
    start: 10,
    steps: [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 50, 75, 100, 200],
    show: (n) => `At ${n}% above the buying price`,
  },
  stopPct: {
    name: 'Stop loss',
    start: 8,
    steps: moves,
    show: (n) => `At ${n}% below the buying price`,
  },
  trailPct: {
    name: 'Trailing stop',
    start: 10,
    steps: moves,
    show: (n) => `At ${n}% below its highest price since buying`,
  },
  maxHours: {
    name: 'Time limit',
    start: 168,
    steps: [1, 2, 4, 6, 12, 24, 48, 72, 120, 168, 336, 720, 1440, 2160, 4320, 8760],
    show: (n) => `After ${holdTime(n)}`,
  },
}
export const exitOrder = ['targetPct', 'stopPct', 'trailPct', 'maxHours'] as const

/** Sizes that divide the account evenly, so the last trade is not left with a sliver. */
export const sizes = [5, 10, 20, 25, 50, 100]

const join = (parts: string[], word: string) =>
  parts.length < 3
    ? parts.join(` ${word} `)
    : `${parts.slice(0, -1).join(', ')}, ${word} ${parts.at(-1)}`

export const coinText = (coins: string[]) =>
  coins.length > 3 ? `${coins.length} coins` : join(coins, 'and')

/** "A 6%" but "an 8%". */
const a = (n: number) => `${/^(8|1[18]$)/.test(String(n)) ? 'an' : 'a'} ${percent(n)}`

const waysOut = (x: Idea) => [
  ...x.sell.map((c) => `when ${say(c)}`),
  ...(x.targetPct ? [`at ${a(x.targetPct)} profit`] : []),
  ...(x.stopPct ? [`at ${a(x.stopPct)} loss`] : []),
  ...(x.trailPct ? [`${x.trailPct}% below its high`] : []),
  ...(x.maxHours ? [`after ${holdTime(x.maxHours)}`] : []),
]

/** The whole strategy in one or two sentences. */
export function describe(x: Idea) {
  const buy = x.buy.length
    ? `Buys ${coinText(x.coins) || 'nothing yet'} when ${join(x.buy.map(say), x.buyAll ? 'and' : 'or')}.`
    : ''
  const ways = waysOut(x)
  return [buy, ways.length ? `Sells ${join(ways, 'or')}.` : ''].filter(Boolean).join(' ')
}

/** What is still missing before a strategy can be tested. */
export function missing(x: Idea) {
  if (!x.coins.length) return 'Choose at least one coin.'
  if (!x.buy.length) return 'Add a rule for buying.'
  if (!x.sell.length && !exitOrder.some((key) => x[key])) return 'Choose at least one way to sell.'
  return ''
}

const base: Idea = {
  coins: ['BTC'],
  buy: [],
  buyAll: true,
  sell: [],
  stopPct: null,
  targetPct: null,
  trailPct: null,
  maxHours: null,
  sizePct: 25,
  every: 4,
  year: null,
}
export type Draft = {
  name: string
  idea: Idea
  /** Set when the rules came from a sentence: what was filled in, and what could not be used. */
  written?: { assumed: string[]; left: string[] }
}
export const blank: Draft = { name: 'My strategy', idea: base }

/** Well-known starting points. None of them is a recommendation, and most do badly. */
export const templates = (coins: string[]): (Draft & { note: string })[] => [
  {
    name: 'Buy the dip',
    note: 'Buys a sharp fall and hopes for a bounce.',
    idea: {
      ...base,
      coins,
      every: 1,
      buy: [{ kind: 'move', side: 'down', pct: 8, hours: 24 }],
      targetPct: 6,
      stopPct: 8,
      maxHours: 168,
    },
  },
  {
    name: 'Breakout',
    note: 'Buys new highs and leaves at new lows.',
    idea: {
      ...base,
      coins,
      buy: [{ kind: 'extreme', side: 'high', days: 20 }],
      sell: [{ kind: 'extreme', side: 'low', days: 10 }],
    },
  },
  {
    name: 'Golden cross',
    note: 'Holds Bitcoin only while its short average is above its long one.',
    idea: {
      ...base,
      sizePct: 100,
      every: 24,
      buy: [{ kind: 'cross', side: 'above', short: 50, long: 200 }],
      sell: [{ kind: 'cross', side: 'below', short: 50, long: 200 }],
    },
  },
  {
    name: 'RSI bounce',
    note: 'Buys coins that fell fast and sells once they recover.',
    idea: {
      ...base,
      coins: coins.filter((c) => ['BTC', 'ETH', 'SOL', 'XRP'].includes(c)),
      buy: [{ kind: 'rsi', side: 'below', value: 30, bar: 4 }],
      sell: [{ kind: 'rsi', side: 'above', value: 55, bar: 4 }],
      stopPct: 10,
    },
  },
  {
    name: 'Follow Bitcoin',
    note: 'Owns every coin only while Bitcoin is in an uptrend.',
    idea: {
      ...base,
      coins,
      sizePct: 10,
      every: 24,
      buy: [{ kind: 'bitcoin', side: 'above', days: 50 }],
      sell: [{ kind: 'bitcoin', side: 'below', days: 50 }],
    },
  },
  {
    name: 'Monday to Friday',
    note: 'Buys Bitcoin every Monday and sells it on Friday.',
    idea: {
      ...base,
      sizePct: 100,
      every: 24,
      buy: [{ kind: 'weekday', day: 1 }],
      sell: [{ kind: 'weekday', day: 5 }],
    },
  },
]

const side = one('above', 'below')
const upOrDown = one('up', 'down')
const bar: Read<Bar> = (v) => Number(one('1', '4', '24')(String(v))) as Bar
const readers: { [K in Kind]: Read<Extract<Condition, { kind: K }>> } = {
  move: shape({ kind: one('move'), side: upOrDown, pct: num, hours: num }),
  extreme: shape({ kind: one('extreme'), side: one('high', 'low'), days: num }),
  average: shape({ kind: one('average'), side, days: num, pct: num }),
  cross: shape({ kind: one('cross'), side, short: num, long: num }),
  rsi: shape({ kind: one('rsi'), side, value: num, bar }),
  band: shape({ kind: one('band'), side, days: num }),
  macd: shape({ kind: one('macd'), side, bar }),
  streak: shape({ kind: one('streak'), side: upOrDown, days: num }),
  pace: shape({ kind: one('pace'), side: one('calm', 'wild') }),
  funding: shape({ kind: one('funding'), side: one('shorts', 'buyers'), pct: num }),
  bitcoin: shape({ kind: one('bitcoin'), side, days: num }),
  weekday: shape({ kind: one('weekday'), day: num }),
}
const condition: Read<Condition> = (v) => {
  const { kind } = shape({ kind: one(...(Object.keys(readers) as Kind[])) })(v)
  return readers[kind](v)
}
export const readIdea: Read<Idea> = shape({
  coins: list(text),
  buy: list(condition),
  buyAll: flag,
  sell: list(condition),
  stopPct: maybe(num),
  targetPct: maybe(num),
  trailPct: maybe(num),
  maxHours: maybe(num),
  sizePct: num,
  every: bar,
  year: maybe(num),
})

const tested = shape({
  name: text,
  idea: readIdea,
  at: num,
  netPct: num,
  holdPct: num,
  passed: num,
  checks: num,
})
export type Tested = ReturnType<typeof tested>

/** Kept on this phone for each account. Nothing here is sent anywhere except the test itself. */
export type FlexStore = {
  /** How many different ideas were ever tested, including ones no longer listed. */
  ideas: number
  seen: string[]
  tests: Tested[]
}
/** Finished tests kept in the list. */
export const testLimit = 20
export const emptyFlex: FlexStore = { ideas: 0, seen: [], tests: [] }

/** A short name for a strategy's settings. Reading it first puts the fields in a fixed order. */
export function keyOf(x: Idea) {
  let hash = 0x811c9dc5
  for (const letter of JSON.stringify(readIdea(x)))
    hash = Math.imul(hash ^ letter.charCodeAt(0), 0x01000193) >>> 0
  return hash.toString(36)
}

export function decodeFlex(raw: string | null): FlexStore {
  if (!raw) return emptyFlex
  try {
    const { ideas, seen, tests } = shape({ ideas: num, seen: list(text), tests: list((x) => x) })(
      JSON.parse(raw),
    )
    const good = tests.flatMap((x) => {
      try {
        return [tested(x)]
      } catch {
        return []
      }
    })
    return { ideas: Math.max(ideas, seen.length), seen, tests: good }
  } catch {
    return emptyFlex
  }
}

/** Ideas tried once this one is counted. Testing the same settings again adds nothing. */
export const ideasWith = (store: FlexStore, x: Idea) =>
  store.ideas + (store.seen.includes(keyOf(x)) ? 0 : 1)

/** Add a finished test to the top of the list. A repeat replaces its older entry. */
export function remember(store: FlexStore, { name, idea }: Draft, r: Appraisal, at: number) {
  const key = keyOf(idea)
  const test: Tested = {
    name,
    idea,
    at,
    netPct: r.result.netPct,
    holdPct: r.hold.netPct,
    passed: r.checks.filter((c) => c.passed).length,
    checks: r.checks.length,
  }
  return {
    ideas: ideasWith(store, idea),
    seen: [key, ...store.seen.filter((k) => k !== key)].slice(0, 300),
    tests: [test, ...store.tests.filter((t) => keyOf(t.idea) !== key)].slice(0, testLimit),
  }
}
export const forget = (store: FlexStore, key: string): FlexStore => ({
  ...store,
  tests: store.tests.filter((t) => keyOf(t.idea) !== key),
})

const info = shape({
  ready: flag,
  /** Whether the API can turn a sentence into rules. */
  ai: flag,
  from: num,
  to: num,
  start: num,
  feePct: num,
  floorPct: num,
  coins: list(shape({ coin: text, name: text, until: maybe(num) })),
})
export type FlexInfo = ReturnType<typeof info>
/** What can be tested, or null when no past prices have been downloaded. */
export const parseInfo = (v: unknown): FlexInfo | null =>
  shape({ ready: flag })(v).ready ? info(v) : null

const half = shape({ from: num, to: num, netPct: num, holdPct: num, trades: num })
const appraisal = shape({
  from: num,
  to: num,
  days: num,
  start: num,
  result: shape({
    netPct: num,
    annualPct: num,
    worstFallPct: num,
    trades: num,
    stillOpen: num,
    winPct: maybe(num),
    averagePct: maybe(num),
    medianHoldHours: maybe(num),
    investedPct: num,
    worstMonth: maybe(shape({ month: text, pct: num })),
    dollars: shape({ move: num, spread: num, fees: num, floor: num, funding: num, net: num }),
  }),
  hold: shape({ netPct: num, worstFallPct: num }),
  curve,
  halves: list(half),
  years: list(shape({ year: num, netPct: num, holdPct: num, trades: num })),
  coins: list(shape({ coin: text, name: text, trades: num, net: num, prices: list(maybe(num)) })),
  stress: shape({ doubled: maybe(num), later: maybe(num) }),
  withoutBest: maybe(shape({ coin: text, openedAt: num, netPct: num })),
  nearby: list(
    shape({
      part: one('buy', 'sell', 'exit'),
      index: num,
      field: text,
      value: num,
      netPct: num,
      trades: num,
    }),
  ),
  luck: maybe(
    shape({
      versions: num,
      beat: num,
      own: num,
      typical: num,
      low: num,
      high: num,
      counts: list(num),
    }),
  ),
  /** The same weeks in random orders, which only changes the worst fall. */
  order: maybe(shape({ versions: num, worse: num, typicalPct: num, roughPct: num })),
  truth: shape({ buy: list(maybe(num)), sell: list(maybe(num)), all: maybe(num) }),
  skipped: shape({ money: num, small: num, price: num }),
  trades: list(
    shape({
      coin: text,
      openedAt: num,
      closedAt: num,
      entry: num,
      exit: num,
      net: num,
      netPct: num,
      reason: text,
    }),
  ),
  open: list(shape({ coin: text, openedAt: num, entry: num, price: num, netPct: num })),
  checks: list(shape({ label: text, need: text, got: text, passed: flag, doubt: text })),
})
export type Appraisal = ReturnType<typeof appraisal>
export type FlexTrade = Appraisal['trades'][number]
export const parseAppraisal: Read<Appraisal> = appraisal

/** The API understood the test and said no, with a reason worth showing. */
export class FlexRefused extends Error {}

/** Ask the lab to do something. A refusal carries the API's own reason. */
export async function postLab<T>(
  origin: string | undefined,
  path: string,
  body: object,
  parse: Read<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!origin) throw new Error('Missing API address')
  const response = await fetch(`${origin}/v1/quant/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    cache: 'no-store',
    redirect: 'error',
  })
  if (response.status === 409)
    throw new FlexRefused(shape({ message: text })(await response.json()).message)
  if (response.status === 429)
    throw new FlexRefused('Other tests are still running. Try again in a moment.')
  if (!response.ok) throw new Error(`Quant Lab responded ${response.status}`)
  return parse(await response.json())
}

export const sendFlex = (
  origin: string | undefined,
  strategy: Idea,
  ideas: number,
  signal?: AbortSignal,
) => postLab(origin, 'flex', { strategy, ideas }, parseAppraisal, signal)

const never = (r: Appraisal) => !r.result.trades && !r.result.stillOpen

/** The verdict in one line, then the strongest reason to doubt it. */
export function outcome(r: Appraisal, x: Idea): { title: string; text: string } {
  if (never(r)) return { title: 'It never bought anything.', text: whyNever(r, x) }
  const [own, held] = [r.result.netPct, r.hold.netPct]
  const title =
    own > 0
      ? own > held
        ? 'It beat just holding.'
        : 'It made money, but just holding made more.'
      : own > held
        ? 'It lost money, but less than just holding.'
        : held > 0
          ? 'It lost money while just holding made some.'
          : 'It lost more than just holding.'
  const doubt = r.checks.find((c) => !c.passed)?.doubt
  return {
    title,
    text: doubt ?? 'It passed every check. That is rare, and it still only describes the past.',
  }
}

const failedIn = (r: Appraisal) => r.checks.filter((c) => !c.passed).length
export const samePeriod = (a: Appraisal, b: Appraisal) => a.from === b.from && a.to === b.to

/** Two tests side by side. The one with fewer failed checks holds up better, not the richer one. */
export function versus(a: Appraisal, b: Appraisal): { title: string; text: string } {
  if (never(a) && never(b))
    return { title: 'Neither one bought anything.', text: 'Make a buying rule easier to meet.' }
  if (never(a) || never(b))
    return {
      title: `Only number ${never(a) ? 2 : 1} bought anything.`,
      text: 'There is nothing to compare until both have trades.',
    }
  const [first, second] = [failedIn(a), failedIn(b)]
  const passed = (r: Appraisal) => `${r.checks.length - failedIn(r)} of ${r.checks.length}`
  const text = [`Number 1 passed ${passed(a)} checks and number 2 passed ${passed(b)}.`]
  if (!samePeriod(a, b))
    text.push('They cover different periods, so compare each with holding, not with each other.')
  const richer = a.result.netPct > b.result.netPct ? 1 : 2
  const better = first < second ? 1 : 2
  if (first !== second && richer !== better && samePeriod(a, b))
    text.push(`Number ${richer} ended with more, but it has more reasons for doubt.`)
  if (Math.min(first, second)) text.push('Neither one passed everything, so neither is proven.')
  return {
    title: first === second ? 'Neither holds up better.' : `Number ${better} holds up better.`,
    text: text.join(' '),
  }
}

/** The settings in which two strategies differ, in words. */
export function differences(a: Idea, b: Idea) {
  const parts: [string, (x: Idea) => string][] = [
    ['Coins', (x) => join(x.coins, 'and')],
    ['Buys when', (x) => join(x.buy.map(say), x.buyAll ? 'and' : 'or')],
    ['Sells', (x) => join(waysOut(x), 'or')],
    ['Each trade', (x) => `${x.sizePct}% of the account`],
    [
      'Checks its rules',
      (x) => ({ 1: 'every hour', 4: 'every 4 hours', 24: 'once a day' })[x.every],
    ],
    ['Past prices', (x) => (x.year ? String(x.year) : 'all')],
  ]
  return parts.flatMap(([label, show]) =>
    show(a) === show(b) ? [] : [{ label, first: show(a), second: show(b) }],
  )
}

/** What to do after reading a result, so nobody is left with only a number. */
export function nextText(r: Appraisal) {
  if (never(r))
    return 'Next: press “Change it and test again” and make a buying rule easier to meet.'
  const failed = r.checks.filter((c) => !c.passed).length
  return failed
    ? `Next: read the ${failed === 1 ? 'failed check' : 'failed checks'} below, then change one thing and test again.`
    : 'Next: follow it on live prices, at the end of this page.'
}

/** This test beside the one before it. More profit alone is not called better. */
export function lastText(r: Appraisal, last: Tested) {
  const passed = r.checks.filter((c) => c.passed).length
  const before = last.checks
    ? `${pct(last.netPct)} with ${last.passed} of ${last.checks} checks passed`
    : 'it never bought anything'
  const now = `${pct(r.result.netPct)} with ${passed}`
  return `Your last test: ${before}. This one: ${now}.`
}

function whyNever(r: Appraisal, x: Idea) {
  const { money, small, price } = r.skipped
  if (small)
    return 'Each trade was too small for the smallest order Kraken takes. Use a bigger size.'
  if (money || price) return 'Its signals came when it could not trade.'
  const off = x.buy.findIndex((_, i) => !r.truth.buy[i])
  if (off >= 0) return `${capital(say(x.buy[off]))} was never true. Try an easier number.`
  return 'Its buying rules were never true at the same time. Try fewer rules, or “any of these”.'
}

/** One nearby setting in words, with the changed number in place. */
export function nearbyText(x: Idea, n: Appraisal['nearby'][number]) {
  if (n.part !== 'exit')
    return capital(say({ ...x[n.part][n.index], [n.field]: n.value } as Condition))
  const { name } = exits[n.field as Exit]
  return `${name} ${n.field === 'maxHours' ? holdTime(n.value) : percent(n.value)}`
}

/** Why a trade was closed. */
export function reasonText(x: Idea, reason: string) {
  if (reason === 'ended') return 'Kraken removed the coin'
  const known: Record<string, Exit> = {
    target: 'targetPct',
    stop: 'stopPct',
    trail: 'trailPct',
    time: 'maxHours',
  }
  if (known[reason]) return exits[known[reason]].name
  const rule = x.sell[Number(reason.replace('rule-', ''))]
  return rule ? capital(say(rule)) : 'Sold'
}

/** How often a rule was true, in words that stay useful near 0% and 100%. */
export const oftenText = (share: number | null) =>
  share === null
    ? 'Not enough history'
    : share === 0
      ? 'Never true'
      : share < 0.1
        ? 'True under 0.1% of the time'
        : `True ${share < 10 ? share.toFixed(1) : Math.round(share)}% of the time`

/**
 * A price line that breaks where there was no price, with room for a marker at each edge. Trades
 * happen between the daily prices, so theirs are given too and always fit inside.
 */
export function pricePlot(
  prices: (number | null)[],
  width: number,
  height: number,
  traded: number[] = [],
) {
  const known = [...prices.filter((p): p is number => p !== null), ...traded]
  const [high, low] = [Math.max(...known), Math.min(...known)]
  const x = (i: number) => 6 + (i / Math.max(1, prices.length - 1)) * (width - 12)
  const y = (p: number) =>
    high === low ? height / 2 : 14 + ((high - p) / (high - low)) * (height - 28)
  const path = prices
    .map((p, i) =>
      p === null ? '' : `${prices[i - 1] == null ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p).toFixed(1)}`,
    )
    .join('')
  return { path, x, y, high, low }
}

/** Small triangles drawn as one shape. Each points at its trade from just outside the line. */
export const markers = (spots: [number, number][], up: boolean, size: number) =>
  spots
    .map(([x, y]) => {
      const [tip, base] = [2, 2 + 1.8 * size].map((n) => (y + (up ? n : -n)).toFixed(1))
      const [left, right] = [x - size, x + size].map((n) => n.toFixed(1))
      return `M${x.toFixed(1)} ${tip}L${left} ${base}L${right} ${base}Z`
    })
    .join('')
