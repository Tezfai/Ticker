import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createApi } from '../src/app.js'
import { asClaimed, createCoach, createDesk, grounded, keyOf } from '../src/quant/agents.js'
import { appraise, checksFor } from '../src/quant/appraise.js'
import { createAssistant, notesOn, readStrategy, tidy, unused } from '../src/quant/assistant.js'
import { inventedMarkets } from '../src/quant/controls.js'
import type { Strategy } from '../src/quant/flex.js'
import { createFollow, resultOf } from '../src/quant/follow.js'
import { addFunding, bucket, emptySeries, type Quote, toHourly } from '../src/quant/history.js'
import { createQuant } from '../src/quant/index.js'
import type { Kraken } from '../src/quant/kraken.js'
import { hour, universe } from '../src/quant/plan.js'
import { save } from '../src/quant/store.js'

const root = mkdtempSync(join(tmpdir(), 'agents-'))
after(() => rmSync(root, { recursive: true, force: true }))
const fresh = () => mkdtempSync(join(root, 'case-'))

const dip = { kind: 'move', side: 'down', pct: 4, hours: 6 }
const raw = { coins: ['BTC', 'ETH'], buy: [dip], maxHours: 12, sizePct: 50, every: 1 }
const x = readStrategy(raw) as Strategy

/** An AI that gives prepared answers in order and remembers what it was asked. */
function fakeAi(...answers: unknown[]) {
  const asked: { system: string; user: string }[] = []
  const fetcher = (async (_url: string, init: { body: string }) => {
    const [system, user] = JSON.parse(init.body).messages
    asked.push({ system: system.content, user: user.content })
    const next = answers.shift()
    if (next === undefined) return new Response('', { status: 500 })
    const content = typeof next === 'string' ? next : JSON.stringify(next)
    return Response.json({ choices: [{ message: { content } }] })
  }) as unknown as typeof fetch
  return { fetcher, asked }
}
const ai = { openaiKey: 'test-only' }
const refused = (match: RegExp) => ({ name: 'Error', message: match })

test('an AI’s settings are checked like a stranger’s', () => {
  assert.equal(x.stopPct, null)
  assert.equal(readStrategy({ ...raw, leverage: 5 }), null)
  assert.equal(readStrategy({ ...raw, coins: ['DOGE'] }), null)
  assert.equal(readStrategy({ ...raw, maxHours: null }), null)
  assert.equal(readStrategy('rm -rf'), null)
  // A limit that is repeated as a made-up selling rule is dropped, but never guessed at.
  const twice = { ...raw, sell: [{ kind: 'maxHours', side: 'above', hours: 12 }] }
  assert.deepEqual(readStrategy(twice), x)
  assert.equal(readStrategy({ ...twice, maxHours: null }), null)
  assert.equal(readStrategy({ ...raw, sell: [{ kind: 'panic' }] }), null)
  // Order of coins and rules changes nothing about the trades.
  const other = {
    ...x,
    coins: ['ETH', 'BTC'],
    buy: [{ hours: 6, pct: 4, side: 'down', kind: 'move' }],
  }
  assert.equal(keyOf(other as Strategy), keyOf(x))
  assert.notEqual(keyOf({ ...x, maxHours: 13 }), keyOf(x))
})

test('numbers that the rules don’t hold are noticed, whatever unit they were written in', () => {
  assert.deepEqual(
    unused('Buy BTC and ETH when they fall 4% in 6 hours, sell after half a day', x),
    [],
  )
  assert.deepEqual(
    unused('Buy a 4% fall, sell after 0.5 days with a 3% stop on $1,000', x),
    [3, 1000],
  )
  const rsi = readStrategy({ ...raw, buy: [{ kind: 'rsi', side: 'below', value: 30, bar: 4 }] })
  assert.deepEqual(unused('RSI 14 under 30 on the 4 hour chart', rsi as Strategy), [])
  assert.equal(
    grounded('It lost 3.5% in 2024. It fell 80% once. Too few trades.', '{"a":-3.5,"b":2024}'),
    'It lost 3.5% in 2024. Too few trades.',
  )
  // Rounding is honest. A new number is not, and neither is rounding something small up to 1.
  assert.equal(
    grounded('It lost 10%. It won 62%. It lost 11%. It made 1%.', '[-10.03, 62.3, 0.6]'),
    'It lost 10%. It won 62%.',
  )
  assert.equal(tidy('Raise stopPct to 15.', 99), 'Raise stop loss to 15.')
})

test('a sentence becomes settings, with what was assumed and what was left out', async () => {
  const folder = fresh()
  const say = fakeAi(
    { possible: true, name: 'Dip buyer', strategy: { ...raw, sizePct: 500 } },
    {
      possible: true,
      name: 'Dip buyer',
      strategy: raw,
      assumed: ['Sells after\u0000 12 hours', 'Buys after a 4% drop'],
      left: ['Doge'],
    },
    { possible: false, reason: 'It needs betting on a fall.' },
  )
  const assistant = createAssistant({ folder, ai, dailyCalls: 4, fetcher: say.fetcher })
  const made = await assistant.draft('buy btc eth and doge after a 4% drop in 6 hours, 7% target')
  assert.deepEqual(made.strategy, x)
  assert.deepEqual(made.assumed, ['Sells after 12 hours'])
  assert.deepEqual(made.left, ['Doge', 'The number 7 from your text'])
  assert.match(say.asked[1].user, /did not follow the format/)
  assert.equal(made.allowance.left, 2)
  await assert.rejects(assistant.draft('short bitcoin with leverage'), refused(/betting on a fall/))
  // Failures count too, so a broken provider can't be asked forever.
  await assert.rejects(
    assistant.draft('buy when it is cheap'),
    refused(/couldn’t turn that into rules/),
  )
  await assert.rejects(
    assistant.draft('buy when it is cheap'),
    refused(/limit of 4 AI calls is used up/),
  )
  assert.equal(say.asked.length, 4)
})

test('what the AI says about its own work is kept only where the rules bear it out', () => {
  const notes = notesOn(
    'buy btc and eth after a 4% fall in 6 hours, sell after half a day, news too',
    x,
    {
      assumed: ['Buys a 4% fall', 'All coins', 'Puts 50% in each trade', 'Stop loss at 8%'],
      left: ['sell after 12 hours', 'news', 'a 9% target'],
    },
  )
  assert.deepEqual(notes, { assumed: ['Puts 50% in each trade'], left: ['news', 'a 9% target'] })
  const said = { assumed: [], left: ['buy all the coins'] }
  const every = { ...x, coins: universe.map((c) => c.coin) as Strategy['coins'] }
  assert.deepEqual(notesOn('', every, said).left, [])
  assert.deepEqual(notesOn('', x, said).left, said.left)
  const friday = { ...x, sell: [{ kind: 'weekday', day: 5 }] as Strategy['sell'] }
  const day = { assumed: [], left: ['Sell Friday', 'sell on Tuesday'] }
  assert.deepEqual(notesOn('', friday, day).left, ['sell on Tuesday'])
})

test('a test matches the idea as written, so exits it never mentioned are taken out', () => {
  const busy = {
    ...x,
    sell: [{ kind: 'weekday', day: 5 }] as Strategy['sell'],
    stopPct: 10,
    targetPct: 50,
    maxHours: 168,
  }
  const kept = asClaimed(busy, 'Buys falls and sells on Friday, after 7 days or at a 10% loss.')
  assert.deepEqual([kept.stopPct, kept.targetPct, kept.maxHours], [10, null, 168])
  assert.deepEqual(asClaimed({ ...busy, sell: [] }, 'Buys falls.').targetPct, 50)
})

test('the daily limit survives a restart, starts again the next day and fails closed', async () => {
  const folder = fresh()
  let now = new Date(2027, 0, 5, 22).getTime()
  const make = (keys: object = ai, dailyCalls = 2) =>
    createAssistant({ folder, ai: keys, dailyCalls, clock: () => now, fetcher: fakeAi().fetcher })
  await assert.rejects(make().draft('buy every dip and sell later'))
  assert.equal(make().allowance().left, 0)
  now += 3 * 3600 * 1000
  assert.equal(make().allowance().left, 2)
  save(join(folder, 'agents', 'usage.json'), '{"day":')
  assert.equal(make().allowance().left, 0)
  assert.throws(() => make({}).need(1), refused(/needs an AI key/))
  assert.throws(() => make(ai, 0).need(1), refused(/needs an AI key/))
})

const market = inventedMarkets(8, 1040)
const flex = {
  info: () => ({ ready: true as const }),
  test: async (s: Strategy, ideas: number) => {
    const r = await appraise(s, market)
    return { ...r, checks: checksFor(r, ideas) }
  },
} as unknown as Parameters<typeof createDesk>[0]['flex']
const proposal = (strategy: object, name = 'Panic sellers') => ({
  name,
  claim: 'Buys a fall of 4% in 6 hours. It made 900% before.',
  otherSide: 'People who sell in fear.',
  whyAgain: 'Fear returns.',
  whyLasting: 'Few want to buy then.',
  wrongIf: 'It loses money after costs.',
  strategy,
})

test('a run registers every idea before scoring it, and only the code decides', async () => {
  const folder = fresh()
  const other = { ...raw, maxHours: 24 }
  const say = fakeAi(
    { proposals: [proposal(raw), proposal(other, 'Longer'), proposal({ ...raw, coins: [] })] },
    {
      reviews: [
        {
          trial: 'A001',
          doubts: ['It passed and is certain to earn 9999%.', 'Few people sell in fear for long.'],
          verdict: 'passed',
        },
        { trial: 'A099', doubts: ['Unknown'] },
      ],
    },
    { proposals: [proposal({ ...raw, coins: ['ETH', 'BTC'] })] },
  )
  const assistant = createAssistant({ folder, ai, fetcher: say.fetcher })
  const desk = createDesk({ folder, flex, assistant, labTrials: () => 4 })
  const first = desk.start('  sharp   falls ', 3)
  assert.equal(first.now?.stage, 'researching')
  assert.equal(first.runs[0].topic, 'sharp falls')
  assert.throws(() => desk.start('', 0), refused(/already working/))
  await desk.idle()

  const view = desk.view()
  const [run] = view.runs
  assert.equal(view.now, null)
  assert.deepEqual(
    [run.proposed, run.unusable, run.repeated, run.skeptic, run.problem],
    [3, 1, 0, true, null],
  )
  assert.deepEqual(
    run.proposals.map((p) => p.trial),
    ['A001', 'A002'],
  )
  for (const p of run.proposals) {
    assert.equal(p.ideas, 3 + 4 + 2)
    assert.equal(p.verdict, p.checks.every((c) => c.passed) ? 'passed' : 'rejected')
    assert.equal(p.reason, p.checks.find((c) => !c.passed)?.doubt ?? '')
  }
  // Invented numbers are cut out of both agents' words.
  assert.equal(run.proposals[0].claim, 'Buys a fall of 4% in 6 hours.')
  assert.deepEqual(run.proposals[0].doubts, ['Few people sell in fear for long.'])
  const log = readFileSync(join(folder, 'agents', 'log.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l).type)
  assert.deepEqual(log, ['run', 'registered', 'registered', 'scored', 'scored', 'doubts', 'end'])
  // The skeptic is a separate conversation that never sees prices or keys.
  assert.notEqual(say.asked[0].system, say.asked[1].system)
  assert.doesNotMatch(say.asked[1].user, /test-only|"prices"|"curve"/)

  assert.equal(desk.extra(x), 6)
  assert.equal(desk.extra({ ...x, maxHours: 13 }), 0)
  // A repeat is recognised and not tested again, and a restart remembers everything.
  const again = createDesk({ folder, flex, assistant, labTrials: () => 4 })
  again.start('', 3)
  await again.idle()
  assert.match(say.asked[2].user, /"outcome":"rejected"|"outcome":"passed"/)
  assert.deepEqual(
    [again.view().runs[0].repeated, again.view().runs[0].proposals.length, again.view().trials],
    [1, 0, 2],
  )
})

test('no idea, no answer and a crash are all shown for what they are', async () => {
  const folder = fresh()
  const say = fakeAi({ proposals: [] }, 'not json', 'still not json')
  const assistant = createAssistant({ folder, ai, fetcher: say.fetcher })
  const desk = createDesk({ folder, flex, assistant, labTrials: () => 0 })
  desk.start('', 0)
  await desk.idle()
  assert.deepEqual([desk.view().runs[0].proposed, desk.view().runs[0].problem], [0, null])
  desk.start('', 0)
  await desk.idle()
  assert.match(desk.view().runs[0].problem ?? '', /no usable answer/)
  const broken = {
    ...flex,
    test: async () => Promise.reject(new Error('C:\\secret\\path')),
  } as unknown as typeof flex
  const lines: string[] = []
  const other = fakeAi({ proposals: [proposal(raw)] })
  const next = createDesk({
    folder,
    flex: broken,
    assistant: createAssistant({ folder, ai, fetcher: other.fetcher }),
    labTrials: () => 0,
    say: (l) => lines.push(l),
  })
  next.start('', 0)
  await next.idle()
  const [p] = next.view().runs[0].proposals
  assert.deepEqual([p.verdict, p.reason], ['blocked', 'The test could not finish.'])
  assert.equal(lines.length, 1)
})

/** Invented five-minute prices for every coin, the same however they are asked for. */
const quoteAt = (symbol: string, at: number): Quote => {
  const k = universe.findIndex((c) => c.symbol === symbol)
  const t = at / 3600
  const price = 100 * (1 + 0.06 * Math.sin(t / 5 + k) + 0.03 * Math.sin(t / 1.7 + 2 * k))
  return {
    at,
    bid: price,
    ask: price * 1.0001,
    sell: price * 0.9999,
    buy: price * 1.0002,
    fresh: true,
  }
}
const listed = new Map(
  universe.filter((c) => c.coin !== 'MATIC').map((c) => [c.symbol, { bid: 1, ask: 2 }]),
)
function fakeKraken(
  broken = () => false,
  /** What this exchange still serves, and which prices it has. */
  serves: { fundingFrom?: () => number; has?: (symbol: string, at: number) => boolean } = {},
) {
  let calls = 0
  const range = (symbol: string, from: number, to: number, step: number) => {
    calls++
    if (broken()) throw new Error('down')
    const out: Quote[] = []
    for (let at = Math.ceil(from / step) * step; at < to; at += step) {
      if (serves.has && !serves.has(symbol, at)) continue
      const q = quoteAt(symbol, at + step - bucket)
      out.push({ ...q, at })
    }
    return out
  }
  const kraken = {
    ticks: async () => ({ at: 0, prices: listed }),
    quotes: async (s: string, from: number, to: number) => range(s, from, to, bucket),
    hourly: async (s: string, from: number, to: number) => range(s, from, to, hour),
    recentRates: async (_: string, from: number) => {
      if (!serves.fundingFrom) return []
      if (broken()) throw new Error('down')
      const first = Math.ceil(Math.max(from, serves.fundingFrom()) / hour) * hour
      return Array.from({ length: 2000 }, (_, i) => {
        const at = first + i * hour
        return { at, absolute: 0.002 * Math.sin(at / 9e4), relative: 2e-5 * Math.sin(at / 9e4) }
      }).filter((r) => r.at <= began / 1000 + 400 * 86400)
    },
  } as unknown as Kraken
  return { kraken, calls: () => calls }
}
const began = Date.UTC(2027, 0, 5, 10, 20)
const order = {
  name: 'Dips',
  strategy: { ...x, coins: ['BTC', 'ETH', 'MATIC'], year: 2024 },
  ideas: 1,
  days: 30,
}

test('following works out the same result as the test engine, in one go or hour by hour', async () => {
  let now = began
  const folders = [fresh(), fresh()]
  const make = (folder: string) =>
    createFollow({ folder, test: flex.test, kraken: fakeKraken().kraken, clock: () => now })
  const [steady, late] = folders.map(make)
  const opened = await steady.start(order)
  await late.start(order)
  const [run] = opened.runs
  const from = Date.UTC(2027, 0, 5, 11) / 1000
  assert.deepEqual(
    [run.id, run.status, run.from, run.gone],
    ['2027-01-05-1', 'waiting', from, ['MATIC']],
  )
  assert.deepEqual([run.strategy.year, run.strategy.coins], [null, ['BTC', 'ETH']])
  assert.ok(run.from > run.startedAt)
  for (let k = 1; k <= 30; k++) {
    now = (from + k * 4 * hour + 120) * 1000
    await steady.view()
  }
  const [a, b] = [(await steady.view()).runs[0], (await late.view()).runs[0]]
  assert.deepEqual(a.result, b.result)
  assert.equal(a.result?.checkedAt, from + 120 * hour)
  assert.ok((a.result?.trades ?? 0) >= 4, `${a.result?.trades} trades`)

  const start = from - 100 * hour
  const market = universe.map(({ symbol, coin }) => {
    if (!['BTC', 'ETH'].includes(coin)) return emptySeries(symbol, start, 221)
    const quotes = Array.from({ length: 221 * 12 }, (_, i) =>
      quoteAt(symbol, start - hour + i * bucket),
    )
    return toHourly(symbol, quotes, start, 221)
  })
  assert.deepEqual(
    resultOf({ ...x, coins: ['BTC', 'ETH'] }, market, from, from + 120 * hour),
    a.result,
  )
  // A restart finds the same run and the same answer.
  assert.deepEqual((await make(folders[0]).view()).runs[0].result, a.result)
})

test('a stopped run keeps its result, limits hold, and missing prices never invent one', async () => {
  let now = began
  let down = false
  const folder = fresh()
  const { kraken, calls } = fakeKraken(() => down)
  const make = () => createFollow({ folder, test: flex.test, kraken, clock: () => now })
  const follow = make()
  await Promise.allSettled([1, 2, 3, 4, 5, 6].map(() => follow.start(order)))
  assert.equal((await follow.view()).runs.length, 5)
  await assert.rejects(follow.start(order), refused(/5 strategies at once/))
  await assert.rejects(
    make().start({ ...order, strategy: { ...x, coins: ['MATIC'] } }),
    refused(/5 strategies at once/),
  )
  now += 5 * hour * 1000
  down = true
  const missing = (await follow.view()).runs[0]
  assert.equal(missing.result, null)
  assert.match(missing.trouble ?? '', /catch up later/)
  down = false
  assert.ok((await follow.view()).runs[0].result)
  follow.stop('2027-01-05-1')
  assert.throws(() => follow.stop('2027-01-05-1'), refused(/already ended/))
  now += 2 * hour * 1000
  await follow.view()
  const ended = (await follow.view()).runs.find((r) => r.id === '2027-01-05-1')
  assert.deepEqual(
    [ended?.status, ended?.result?.checkedAt],
    ['stopped', Date.UTC(2027, 0, 5, 16) / 1000],
  )
  now += 40 * 86400 * 1000
  const later = (await follow.view()).runs
  assert.deepEqual(
    later.map((r) => r.status),
    ['finished', 'finished', 'finished', 'finished', 'stopped'],
  )
  // Finished runs are kept, so they are never asked for again.
  const before = calls()
  assert.deepEqual((await make().view()).runs, later)
  assert.equal(calls(), before)
})

test('a year-long run survives restarts, long breaks and funding that Kraken has deleted', async () => {
  let now = began
  let down = false
  const day = 86400
  const from = Date.UTC(2027, 0, 5, 11) / 1000
  const folder = fresh()
  // Only the last 300 days of funding can still be downloaded.
  const { kraken, calls } = fakeKraken(() => down, {
    fundingFrom: () => now / 1000 - 300 * day,
  })
  const make = () =>
    createFollow({ folder, test: flex.test, kraken, clock: () => now, patience: 60000 })
  // Small trades, so the account still holds real amounts after a year of invented losses.
  const small = { ...order.strategy, sizePct: 5 }
  await make().start({ ...order, strategy: small, days: 180 })
  const at = async (days: number, hours = 0) => {
    now = (from + days * day + hours * hour + 120) * 1000
    return (await make().view()).runs[0]
  }
  // A new process each time, once after a break of three months, once while Kraken is down.
  for (const days of [1, 2.5, 9, 40, 41]) assert.equal((await at(days)).trouble, null)
  down = true
  assert.match((await at(60)).trouble ?? '', /catch up later/)
  down = false
  const middle = await at(131)
  assert.equal(middle.result?.checkedAt, from + 131 * day)

  const follow = make()
  await assert.rejects(
    async () => follow.extend('2027-01-05-1', 90),
    refused(/only be made longer/),
  )
  await follow.extend('2027-01-05-1', 365)
  const longer = await at(200)
  assert.deepEqual([longer.status, longer.days, longer.firstDays], ['running', 365, 180])
  await at(340)
  const before = calls()
  const late = await at(340, 1)
  assert.ok(calls() - before <= 6, `${calls() - before} requests for one more hour`)
  assert.equal(late.catchingUp, false)
  const done = await at(366)
  assert.deepEqual([done.status, done.result?.checkedAt], ['finished', from + 365 * day])
  await assert.rejects(async () => make().extend('2027-01-05-1', 365), refused(/already ended/))

  // The same year in one piece, with all of its funding, gives the same trades to the cent.
  const start = from - 100 * hour
  const length = 365 * 24 + 101
  const market = universe.map(({ symbol, coin }) => {
    if (!['BTC', 'ETH'].includes(coin)) return emptySeries(symbol, start, length)
    const quotes = Array.from({ length: (length - 1) * 12 + 12 }, (_, i) =>
      quoteAt(symbol, start - hour + i * bucket),
    )
    const rates = Array.from({ length }, (_, i) => {
      const t = start + i * hour
      return { at: t, absolute: 0.002 * Math.sin(t / 9e4), relative: 2e-5 * Math.sin(t / 9e4) }
    })
    return addFunding(toHourly(symbol, quotes, start, length), rates)
  })
  const whole = resultOf(
    { ...x, sizePct: 5, coins: ['BTC', 'ETH'] },
    market,
    from,
    from + 365 * day,
  )
  assert.ok(whole.trades > 50 && whole.value > 100, `${whole.trades} trades, $${whole.value}`)
  assert.deepEqual(done.result, whole)
})

test('a removed coin, a silent last hour and a damaged price file never leave a run stuck', async () => {
  let now = began
  const day = 86400
  const from = Date.UTC(2027, 0, 5, 11) / 1000
  const folder = fresh()
  const gone = from + 20 * day
  const { kraken } = fakeKraken(undefined, {
    fundingFrom: () => 0,
    has: (symbol, at) => symbol !== universe[0].symbol || at < gone,
  })
  const make = () =>
    createFollow({ folder, test: flex.test, kraken, clock: () => now, patience: 60000 })
  const at = async (days: number) => {
    now = (from + days * day + 120) * 1000
    return (await make().view()).runs[0]
  }
  await make().start({ ...order, strategy: { ...x, coins: ['BTC'] }, days: 30 })
  const before = await at(10)
  const file = join(folder, 'follow', 'prices', `${universe[0].symbol}.jsonl`)
  writeFileSync(file, 'not a price\n', { flag: 'a' })
  assert.deepEqual((await at(10)).result, before.result)
  assert.ok(existsSync(`${file}.damaged`))
  // Kraken might still answer for the missing hours, so the last result stays for a day.
  assert.match((await at(20.5)).trouble ?? '', /catch up later/)
  const after = await at(22)
  assert.deepEqual([after.trouble, after.status], [null, 'running'])
  assert.equal(after.result?.open.length, 0)
  assert.match((await at(30.5)).trouble ?? '', /catch up later/)
  assert.deepEqual([(await at(33)).trouble, (await at(33)).status], [null, 'finished'])
})

test('the coach needs finished trades, may only suggest one real change, and leaves the run alone', async () => {
  let now = began
  const folder = fresh()
  const follow = createFollow({
    folder,
    test: flex.test,
    kraken: fakeKraken().kraken,
    clock: () => now,
  })
  await follow.start({ ...order, strategy: x })
  const changed = { ...raw, maxHours: 24 }
  const say = fakeAi(
    {
      saw: 'It trades as often as before. It will make 777%.',
      change: 'Hold twice as long.',
      strategy: changed,
    },
    { saw: 'Behaving as tested.', change: 'Keep it.', strategy: raw },
    { saw: 'It will make 777%.', change: 'Hold twice as long.', strategy: changed },
  )
  const assistant = createAssistant({ folder, ai, fetcher: say.fetcher })
  const coach = createCoach({ folder, assistant, follow, clock: () => now })
  await assert.rejects(
    coach.review('2027-01-05-1'),
    refused(/at least 5 finished trades\. This run has 0/),
  )
  await assert.rejects(coach.review('2027-01-05-9'), refused(/no longer exists/))
  assert.equal(say.asked.length, 0)
  now += 6 * 86400 * 1000
  const before = await follow.find('2027-01-05-1')
  const review = await coach.review('2027-01-05-1')
  assert.deepEqual([review.saw, review.strategy?.maxHours], ['It trades as often as before.', 24])
  const second = await coach.review('2027-01-05-1')
  assert.deepEqual([second.change, second.strategy], ['', null])
  assert.deepEqual(coach.latest('2027-01-05-1'), second)
  // When only invented numbers came back, code states the facts instead.
  const third = await coach.review('2027-01-05-1')
  assert.match(
    third.saw,
    /^It makes about [\d.]+ trades a month\. In the test it made about [\d.]+\.$/,
  )
  assert.deepEqual(await follow.find('2027-01-05-1'), before)
})

test('the agents answer over HTTP, only nearby, and say why they can’t start', async () => {
  const none = undefined
  const serve = (quant?: ReturnType<typeof createQuant>) =>
    createApi(none, none, none, none, none, none, none, none, quant)
  const paths = ['agents', 'draft', 'follow', 'coach']
  for (const path of ['agents', 'follow'])
    assert.equal((await serve().inject(`/v1/quant/${path}`)).statusCode, 404)
  const api = serve(createQuant({ folder: fresh(), kraken: fakeKraken().kraken }))
  const post = (path: string, payload: object, remoteAddress = '192.168.1.20') =>
    api.inject({ method: 'POST', url: `/v1/quant/${path}`, payload, remoteAddress })
  for (const path of paths) {
    assert.equal((await post(path, {}, '203.0.113.9')).statusCode, 404)
    assert.equal((await post(path, { id: '../../x', text: 'a' })).statusCode, 400, path)
  }
  const view = await api.inject('/v1/quant/agents')
  assert.equal(view.headers['cache-control'], 'private, no-store')
  assert.deepEqual([view.json().ready, view.json().runs], [false, []])
  assert.deepEqual((await api.inject('/v1/quant/follow')).json(), {
    runs: [],
    most: 5,
    days: [30, 90, 180, 365],
    coach: false,
  })
  const draft = await post('draft', { text: 'buy every dip of 5%' })
  assert.deepEqual([draft.statusCode, /AI key/.test(draft.json().message)], [409, true])
  const start = await post('agents', { ideas: 2 })
  assert.deepEqual(
    [start.statusCode, start.json().message],
    [409, 'No past prices have been downloaded yet.'],
  )
  const follow = await post('follow', {
    action: 'start',
    name: 'A',
    strategy: x,
    ideas: 1,
    days: 30,
  })
  assert.equal(follow.statusCode, 409)
  assert.equal((await post('follow', { action: 'stop', id: '2027-01-05-1' })).statusCode, 409)
})
