// Checks a claim about a company's or coin's numbers without a language model.
// It answers only when it recognizes every word of the claim. "iPhone revenue was $200B" is not a
// claim about Apple's revenue, and "not above" is not "above", so one unknown word means no answer.

export type FiscalYear = {
  end: string
  revenue?: number
  netIncome?: number
  fcf?: number
  grossProfit?: number
  operatingIncome?: number
}

/** The numbers a claim can be held against, with the citation each one came from. */
export type Figures = {
  price?: number
  changePct?: number
  /** What the change is measured over, such as "since the previous close". */
  changeOver?: string
  marketCap?: number
  pe?: number
  /** Oldest first. */
  years?: FiscalYear[]
  priceId?: string
  annualId?: string
}

export type Checked = { supported: boolean; explanation: string; ids: string[] }

const metrics = {
  marketCap: { name: 'market value', words: /\bmarket (?:cap(?:italization)?|value)\b/ },
  grossMargin: { name: 'gross margin', words: /\bgross (?:profit )?margins?\b/ },
  operatingMargin: { name: 'operating margin', words: /\boperating (?:profit )?margins?\b/ },
  fcfMargin: { name: 'free cash flow margin', words: /\b(?:free cash flow|fcf) margins?\b/ },
  netMargin: { name: 'net margin', words: /\b(?:net |net profit |profit |net income )margins?\b/ },
  grossProfit: { name: 'gross profit', words: /\bgross (?:profits?|income)\b/ },
  operatingIncome: { name: 'operating income', words: /\boperating (?:profits?|income)\b/ },
  fcf: { name: 'free cash flow', words: /\b(?:free cash flow|fcf)\b/ },
  pe: {
    name: 'P/E',
    words: /\b(?:trailing )?(?:p\/e|pe|price[ -]to[ -]earnings)\b(?: ratio| multiple)?/,
  },
  netIncome: {
    name: 'net income',
    words: /\b(?:net (?:income|profits?|earnings)|profits?|earnings)\b/,
  },
  revenue: { name: 'revenue', words: /\b(?:net )?(?:revenues?|sales)\b/ },
  price: {
    name: 'price',
    words: /\b(?:(?:stock|share) price|price|priced|trades|trading|traded|trade)\b/,
  },
} as const
type Metric = keyof typeof metrics
const percentMetrics: Metric[] = ['grossMargin', 'operatingMargin', 'fcfMargin', 'netMargin']
const yearly: Metric[] = [
  ...percentMetrics,
  'grossProfit',
  'operatingIncome',
  'fcf',
  'netIncome',
  'revenue',
]

const above =
  /\b(?:above|over|(?:more|greater|higher) than|exceed(?:s|ed)?|topp?ed|surpass(?:es|ed)?)\b|>/
const below = /\b(?:below|under|(?:less|lower|fewer) than)\b|</
const least = /\b(?:at least|no less than)\b|≥|>=/
const most = /\b(?:at most|no more than)\b|≤|<=/
const rising = /\b(?:grew|grown|rose|risen|increased|gained|jumped|climbed|up)\b/
const falling = /\b(?:fell|fallen|dropped|declined|decreased|shrank|down|lost)\b/
const filler = new Set(
  `a an the of in is was were are has have had been its it s for at to by with and on last year
  annual annually yearly fiscal fy full over reported posted made generated earned had total currently now
  today latest current about around roughly approximately nearly almost company stock stocks share shares
  inc corp stands sits usd dollars came as audited just`.split(/\s+/),
)
const scales: [RegExp, number][] = [
  [/^(?:trillion|tn|t)$/, 1e12],
  [/^(?:billion|bn|b)$/, 1e9],
  [/^(?:million|mn|m)$/, 1e6],
  [/^(?:thousand|k)$/, 1e3],
]

type Amount = { value: number; kind: 'money' | 'percent' | 'times' | 'plain'; digits: number }

function amountsIn(text: string) {
  const found: Amount[] = []
  const rest = text.replace(
    /([−-])?(\$)?([−-])?(\d[\d,]*(?:\.\d+)?)\s?(trillion|billion|million|thousand|tn|bn|mn|[tbmkx×](?![a-z])|times\b)?(\s?(?:%|percent\b|per cent\b))?/g,
    (_, minus, dollar, inner, digits: string, unit = '', percent) => {
      const size = scales.find(([pattern]) => pattern.test(unit))?.[1] ?? 1
      const value = Number(digits.replaceAll(',', '')) * size * (minus || inner ? -1 : 1)
      const times = /^(?:x|×|times)$/.test(unit)
      const places = digits.split('.')[1]?.length ?? 0
      found.push({
        value,
        kind: percent ? 'percent' : times ? 'times' : dollar || size > 1 ? 'money' : 'plain',
        digits: size / 10 ** places,
      })
      return ' '
    },
  )
  return { found, rest }
}

export function usd(value: number) {
  const size = Math.abs(value)
  const sign = value < 0 ? '−' : ''
  for (const [unit, letter] of [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
  ] as const)
    if (size >= unit) return `${sign}$${(size / unit).toFixed(size >= 100 * unit ? 1 : 2)}${letter}`
  return `${sign}$${size.toLocaleString('en-US', size >= 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 })}`
}
const percentText = (n: number) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`

/** The fiscal year a company would call it. A 52-week year can run a few days into January. */
const fiscalYear = (end: string) =>
  Number(end.slice(0, 4)) - (end.slice(5, 7) === '01' && Number(end.slice(8)) <= 7 ? 1 : 0)

function valueIn(metric: Metric, y: FiscalYear | undefined) {
  if (!y) return undefined
  const share = (part?: number) =>
    part !== undefined && y.revenue ? (part / y.revenue) * 100 : undefined
  if (metric === 'grossMargin') return share(y.grossProfit)
  if (metric === 'operatingMargin') return share(y.operatingIncome)
  if (metric === 'netMargin') return share(y.netIncome)
  if (metric === 'fcfMargin') return share(y.fcf)
  return y[metric as 'revenue']
}

/** `names` are the words that mean the subject itself, such as "Apple" and "AAPL". */
export function checkClaim(claim: string, names: string[], f: Figures): Checked | null {
  let text = ` ${claim
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .replace(/[“”"’'!?;:()]/g, ' ')
    .replace(/[.,](?=\s|$)/g, ' ')} `
  for (const name of [...names].sort((a, b) => b.length - a.length))
    text = text
      .replaceAll(` ${name.toLowerCase()} `, ' ')
      .replaceAll(`$${name.toLowerCase()} `, ' ')

  const years: number[] = []
  const named = /\b(?:fiscal|fy)\b|\bfy ?\d/.test(text)
  text = text.replace(/\bfy ?(\d\d)\b/g, 'fy 20$1').replace(/\bfy(?=\d{4}\b)/g, 'fy ')
  text = text.replace(
    /(?<![$\d.,])\b(20[0-3]\d)\b(?![,.]?\d|\s?(?:%|[tbmkx×]\b|percent|billion|million|trillion))/g,
    (_, y) => {
      years.push(Number(y))
      return ' '
    },
  )
  const day = /\b(?:today|(?:(?:past|last) )?(?:24h|24-hours?|24 hours|day))\b/
  const dayMove = day.test(text)
  text = text.replace(day, ' ')
  // The price on hand is the latest one, so it can't judge what a price once was.
  const past = /\b(?:was|were|had|been|traded|last|year|annual|fiscal|fy)\b/.test(text)
  // Without a metric, "Apple made $5" isn't about the price.
  const income = /\b(?:made|generated|earned|reported|posted|total)\b/.test(text)
  const equity = /\b(?:stocks?|shares?)\b/.test(text)

  let metric: Metric | undefined
  for (const key of Object.keys(metrics) as Metric[]) {
    if (!metrics[key].words.test(text)) continue
    if (metric) return null
    metric = key
    text = text.replace(metrics[key].words, ' ')
  }
  const { found, rest } = amountsIn(text)
  text = rest
  // "More than doubled" is "grew more than 100%", and "halved" is "fell 50%".
  const multiple = text.match(
    /\b(more than |over |nearly |almost )?(doubled|tripled|quadrupled|halved)\b/,
  )
  if (multiple) {
    if (found.length) return null
    const value = { doubled: 100, tripled: 200, quadrupled: 300, halved: 50 }[multiple[2]] ?? 0
    found.push({ value, kind: 'percent', digits: 10 })
    const way = multiple[2] === 'halved' ? ' fell ' : ' grew '
    text = text.replace(multiple[0], ` ${multiple[1] ?? ''}${way}`)
  }

  const between = /\bbetween\b/.test(text)
  if (between) text = text.replace('between', ' ')
  const has = (pattern: RegExp) => {
    if (!pattern.test(text)) return false
    text = text.replace(pattern, ' ')
    return true
  }
  // "No more than" contains "more than", so the longer phrases go first.
  const [min, max] = [has(least), has(most)]
  const [more, less] = [has(above), has(below)]
  const [up, down] = [has(rising), has(falling)]
  if ([min, max, more, less, between].filter(Boolean).length > 1 || (up && down)) return null
  if (text.split(/[\s-]+/).some((word) => word && !filler.has(word))) return null
  if (years.length > 1 || found.length > (between ? 2 : 1) || (between && found.length < 2))
    return null

  // "Bitcoin is up 3% today" names no metric, and "AAPL is above $300" can only mean the price.
  const amount = found[0]
  if (!metric && (up || down ? dayMove : amount?.kind === 'money' && amount.digits <= 1 && !income))
    metric = 'price'
  if (!metric || (amount && (up || down) && amount.value < 0)) return null
  const { name } = metrics[metric]
  const known = f.years ?? []
  let period = ''
  let actual: number | undefined
  let ids: (string | undefined)[]

  if (yearly.includes(metric)) {
    const month = Number(known.at(-1)?.end.slice(5, 7))
    // "In 2025" could mean either of two fiscal years when they end in the first half.
    if (
      years.length &&
      !named &&
      month > 0 &&
      month < 6 &&
      fiscalYear(known.at(-1)?.end ?? '') === Number(known.at(-1)?.end.slice(0, 4))
    )
      return null
    const at = years.length
      ? known.findIndex((y) => fiscalYear(y.end) === years[0])
      : known.length - 1
    // "Stock sales" and "earnings a share" aren't the company's sales and earnings.
    if (dayMove || at < 0 || equity) return null
    actual = valueIn(metric, known[at])
    period = ` in the fiscal year that ended ${known[at].end}`
    ids = [f.annualId]
    if (up || down) {
      const days = (Date.parse(known[at].end) - Date.parse(known[at - 1]?.end)) / 86_400_000
      const before = days > 350 && days < 380 ? valueIn(metric, known[at - 1]) : undefined
      if (actual === undefined || before === undefined || before <= 0) return null
      // A margin moves in points, which people word in too many ways to guess at.
      if (percentMetrics.includes(metric) && amount) return null
      if (percentMetrics.includes(metric)) actual -= before
      else actual = (actual / before - 1) * 100
      return moved(actual)
    }
  } else {
    if (years.length || (past && !dayMove)) return null
    if (up || down) {
      if (metric !== 'price' || !dayMove || f.changePct === undefined) return null
      ids = [f.priceId]
      return moved(f.changePct)
    }
    if (metric === 'price') [actual, ids] = [f.price, [f.priceId]]
    else [actual, ids] = [metric === 'pe' ? f.pe : f.marketCap, [f.priceId, f.annualId]]
  }

  function moved(change: number): Checked | null {
    if (amount && amount.kind !== 'percent') return null
    const size = up ? change : -change
    const right =
      size > 0 && (!amount || compare(size, amount.value, Math.max(amount.digits / 2, size / 20)))
    const way = change < 0 ? 'fell' : 'rose'
    const by = percentMetrics.includes(metric as Metric) ? 'points' : '%'
    return {
      supported: right,
      explanation: `${right ? 'Supported' : 'Contradicted'}: ${name} ${way} ${Math.abs(change).toFixed(1)}${by === '%' ? by : ` ${by}`}${period || (f.changeOver ? ` ${f.changeOver}` : '')}.`,
      ids: ids.filter((id) => id !== undefined),
    }
  }
  /** `slack` is how far a rounded number may be off when the claim names no limit. */
  function compare(value: number, claimed: number, slack: number) {
    const rounding = amount ? amount.digits / 2 : 0
    if (more) return value > claimed
    if (less) return value < claimed
    if (min) return value >= claimed - rounding
    if (max) return value <= claimed + rounding
    return Math.abs(value - claimed) <= slack
  }

  if (actual === undefined || !amount) return null
  const share = percentMetrics.includes(metric)
  const expected = share ? ['percent'] : metric === 'pe' ? ['times', 'plain'] : ['money']
  if (!expected.includes(amount.kind)) return null
  // "$478" for a company's revenue has lost its "billion", or means something else.
  if (expected[0] === 'money' && metric !== 'price' && Math.abs(amount.value) < 1e6) return null
  const slack = share ? 1.2 : Math.abs(actual) * (metric === 'pe' ? 0.06 : 0.03)
  const [low, high] = between ? found.map((a) => a.value).sort((a, b) => a - b) : []
  const right = between ? actual >= low && actual <= high : compare(actual, amount.value, slack)
  const show = share ? percentText : metric === 'pe' ? (n: number) => `${n.toFixed(1)}×` : usd
  const limit = more ? 'above ' : less ? 'below ' : min ? 'at least ' : max ? 'at most ' : ''
  const said = between ? `between ${show(low)} and ${show(high)}` : `${limit}${show(amount.value)}`
  const ending = right ? (limit || between ? `, which is ${said}` : '') : `, not ${said}`
  return {
    supported: right,
    explanation: `${right ? 'Supported' : 'Contradicted'}: ${name} ${period ? 'was' : 'is'} ${show(actual)}${period}${ending}.`,
    ids: ids.filter((id) => id !== undefined),
  }
}
