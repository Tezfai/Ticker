import assert from 'node:assert/strict'
import test from 'node:test'
import {
  type Appraisal,
  blank,
  type Condition,
  change,
  decodeFlex,
  describe,
  differences,
  emptyFlex,
  exitOrder,
  exits,
  FlexRefused,
  forget,
  type Idea,
  ideasWith,
  type Kind,
  keyOf,
  kinds,
  markers,
  missing,
  nearbyText,
  oftenText,
  outcome,
  parseInfo,
  pricePlot,
  reasonText,
  remember,
  say,
  sendFlex,
  startFor,
  step,
  templates,
  versus,
} from '../src/flex'

const all = Object.keys(kinds) as Kind[]
const [dip, breakout, golden] = templates(['BTC', 'ETH', 'SOL', 'XRP', 'ADA'])

test('every rule reads as a sentence and starts the other way round for selling', () => {
  assert.equal(all.length, 12)
  for (const kind of all)
    for (const part of ['buy', 'sell'] as const) {
      const words = say(startFor(kind, part))
      assert.ok(words.length > 8 && !/undefined|NaN|null/.test(words), words)
    }
  assert.equal(say(startFor('move', 'buy')), 'the price fell at least 5% in 24 hours')
  assert.equal(say(startFor('move', 'sell')), 'the price rose at least 5% in 24 hours')
  assert.equal(say(startFor('rsi', 'sell')), 'RSI is above 70 on 4-hour prices')
  assert.equal(say(startFor('weekday', 'sell')), 'it is Friday')
  assert.equal(
    say({ kind: 'average', side: 'below', days: 20, pct: 5 }),
    'the price is at least 5% below its 20-day average',
  )
  assert.equal(
    say({ kind: 'funding', side: 'buyers', pct: 0.02 }),
    'buyers pay short sellers at least 0.02% a day',
  )
})

test('settings move along their lists, and the short average stays the shorter one', () => {
  assert.equal(step([1, 2, 5], 2, 1), 5)
  assert.equal(step([1, 2, 5], 5, 1), undefined)
  assert.equal(step([1, 2, 5], 1, -1), undefined)
  // A value from an older version that is no longer on the list still moves.
  assert.equal(step([1, 2, 5], 3, -1), 2)
  const cross: Condition = { kind: 'cross', side: 'above', short: 50, long: 100 }
  assert.deepEqual(change(cross, 'short', 100), { ...cross, short: 100, long: 200 })
  assert.deepEqual(change(cross, 'long', 50), { ...cross, short: 30, long: 50 })
  assert.deepEqual(change(cross, 'long', 5), { ...cross, short: 3, long: 5 })
  for (const kind of all)
    for (const control of kinds[kind].controls) {
      const start = (kinds[kind].start as unknown as Record<string, unknown>)[control.field]
      const known = 'steps' in control ? control.steps : control.options.map((o) => o.key)
      assert.ok((known as unknown[]).includes(start), `${kind} ${control.field}`)
    }
  for (const key of exitOrder) assert.ok(exits[key].steps.includes(exits[key].start), key)
})

test('a strategy is described in plain sentences and says what it still needs', () => {
  assert.equal(
    describe(dip.idea),
    'Buys 5 coins when the price fell at least 8% in 24 hours. Sells at a 6% profit, at an 8% loss, or after 7 days.',
  )
  assert.equal(
    describe(golden.idea),
    'Buys BTC when the 50-day average is above the 200-day average. Sells when the 50-day average is below the 200-day average.',
  )
  const two: Idea = {
    ...blank.idea,
    coins: ['BTC', 'ETH', 'SOL'],
    buy: [startFor('band', 'buy'), startFor('streak', 'buy')],
    buyAll: false,
    trailPct: 5,
    maxHours: 1,
  }
  assert.equal(
    describe(two),
    'Buys BTC, ETH, and SOL when the price is below its 20-day Bollinger band or the price closed lower 3 days in a row. Sells 5% below its high or after 1 hour.',
  )
  assert.equal(describe(blank.idea), '')
  assert.equal(missing(blank.idea), 'Add a rule for buying.')
  assert.equal(missing({ ...two, coins: [] }), 'Choose at least one coin.')
  assert.equal(
    missing({ ...two, trailPct: null, maxHours: null }),
    'Choose at least one way to sell.',
  )
  assert.equal(missing(two), '')
})

const appraisal = (change: object = {}) =>
  ({
    result: { netPct: 5, trades: 12, stillOpen: 0 },
    hold: { netPct: 20 },
    truth: { buy: [3], sell: [], all: 3 },
    skipped: { money: 0, small: 0, price: 0 },
    checks: [
      { label: 'a', passed: true, doubt: 'first' },
      { label: 'b', passed: false, doubt: 'second' },
      { label: 'c', passed: false, doubt: 'third' },
    ],
    ...change,
  }) as unknown as Appraisal

test('the verdict compares with holding and gives the first failed check as the doubt', () => {
  const title = (netPct: number, held: number) =>
    outcome(
      appraisal({ result: { netPct, trades: 3, stillOpen: 0 }, hold: { netPct: held } }),
      dip.idea,
    ).title
  assert.equal(title(30, 20), 'It beat just holding.')
  assert.equal(title(5, 20), 'It made money, but just holding made more.')
  assert.equal(title(-5, -20), 'It lost money, but less than just holding.')
  assert.equal(title(-5, 20), 'It lost money while just holding made some.')
  assert.equal(title(-30, -20), 'It lost more than just holding.')
  assert.equal(outcome(appraisal(), dip.idea).text, 'second')
  const clean = appraisal({ checks: [{ label: 'a', passed: true, doubt: 'x' }] })
  assert.match(outcome(clean, dip.idea).text, /passed every check/)
})

test('of two tests, the one with fewer failed checks holds up better, not the richer one', () => {
  const made = (netPct: number, failed: number, over: object = {}) =>
    appraisal({
      from: 1,
      to: 2,
      result: { netPct, trades: 3, stillOpen: 0 },
      checks: [0, 1, 2].map((i) => ({ label: String(i), passed: i >= failed, doubt: '' })),
      ...over,
    })
  assert.deepEqual(versus(made(50, 2), made(10, 1)), {
    title: 'Number 2 holds up better.',
    text: 'Number 1 passed 1 of 3 checks and number 2 passed 2 of 3. Number 1 ended with more, but it has more reasons for doubt. Neither one passed everything, so neither is proven.',
  })
  assert.equal(
    versus(made(50, 0), made(10, 1)).text,
    'Number 1 passed 3 of 3 checks and number 2 passed 2 of 3.',
  )
  assert.equal(versus(made(50, 1), made(10, 1)).title, 'Neither holds up better.')
  // Money made over different periods says nothing about which is richer.
  const other = versus(made(50, 2), made(10, 1, { from: 0 })).text
  assert.match(other, /different periods/)
  assert.doesNotMatch(other, /ended with more/)
  const never = made(0, 0, { result: { netPct: 0, trades: 0, stillOpen: 0 }, checks: [] })
  assert.equal(versus(never, made(1, 0)).title, 'Only number 2 bought anything.')
  assert.equal(versus(made(1, 0), never).title, 'Only number 1 bought anything.')
  assert.equal(versus(never, never).title, 'Neither one bought anything.')
})

test('two strategies are compared by the settings that differ', () => {
  assert.deepEqual(differences(dip.idea, dip.idea), [])
  assert.deepEqual(differences(dip.idea, { ...dip.idea, stopPct: 10, every: 24 }), [
    {
      label: 'Sells',
      first: 'at a 6% profit, at an 8% loss, or after 7 days',
      second: 'at a 6% profit, at a 10% loss, or after 7 days',
    },
    { label: 'Checks its rules', first: 'every hour', second: 'once a day' },
  ])
  // Two lists of five coins are named in full, because "5 coins" would hide the difference.
  const [coins] = differences(dip.idea, { ...dip.idea, coins: ['BTC', 'ETH', 'SOL', 'XRP', 'DOT'] })
  assert.match(coins.first, /ADA/)
  assert.match(coins.second, /DOT/)
})

test('a strategy that never bought says why', () => {
  const none = { netPct: 0, trades: 0, stillOpen: 0 }
  const why = (change: object, x = dip.idea) =>
    outcome(appraisal({ result: none, checks: [], ...change }), x)
  assert.equal(why({}).title, 'It never bought anything.')
  assert.match(why({ truth: { buy: [0], sell: [], all: 0 } }).text, /24 hours was never true/)
  const both = { ...dip.idea, buy: [dip.idea.buy[0], breakout.idea.buy[0]] }
  assert.match(
    why({ truth: { buy: [2, 3], sell: [], all: 0 } }, both).text,
    /never true at the same time/,
  )
  assert.match(why({ skipped: { money: 0, small: 4, price: 0 } }).text, /bigger size/)
})

test('results are put in words the strategy uses', () => {
  const change = { index: 0, netPct: 1, trades: 1 }
  assert.equal(
    nearbyText(dip.idea, { ...change, part: 'buy', field: 'pct', value: 6.4 }),
    'The price fell at least 6.4% in 24 hours',
  )
  assert.equal(
    nearbyText(dip.idea, { ...change, part: 'exit', field: 'stopPct', value: 10 }),
    'Stop loss 10%',
  )
  assert.equal(
    nearbyText(dip.idea, { ...change, part: 'exit', field: 'maxHours', value: 210 }),
    'Time limit 8.8 days',
  )
  assert.equal(reasonText(dip.idea, 'target'), 'Take profit')
  assert.equal(reasonText(dip.idea, 'ended'), 'Kraken removed the coin')
  assert.equal(reasonText(breakout.idea, 'rule-0'), 'The price is at a new 10-day low')
  assert.equal(reasonText(breakout.idea, 'rule-9'), 'Sold')
  assert.deepEqual([null, 0, 0.04, 2.64, 68.7].map(oftenText), [
    'Not enough history',
    'Never true',
    'True under 0.1% of the time',
    'True 2.6% of the time',
    'True 69% of the time',
  ])
})

test('tests are kept on the phone, and only new ideas raise the count', () => {
  let store = remember(emptyFlex, dip, appraisal(), 1000)
  assert.deepEqual([store.ideas, store.tests.length], [1, 1])
  assert.deepEqual([store.tests[0].passed, store.tests[0].checks], [1, 3])
  // The same settings under another name, with the fields in another order, are the same idea.
  const { coins, ...rest } = dip.idea
  const again = { name: 'Renamed', idea: { ...rest, coins } as Idea }
  assert.equal(keyOf(again.idea), keyOf(dip.idea))
  assert.equal(ideasWith(store, again.idea), 1)
  store = remember(store, again, appraisal(), 2000)
  assert.deepEqual([store.ideas, store.tests.length, store.tests[0].name], [1, 1, 'Renamed'])
  assert.equal(ideasWith(store, { ...dip.idea, year: 2024 }), 2)
  for (let maxHours = 1; maxHours <= 30; maxHours++)
    store = remember(store, { name: 'x', idea: { ...dip.idea, maxHours } }, appraisal(), maxHours)
  assert.deepEqual([store.ideas, store.tests.length], [31, 20])
  // Removing a test does not make the reader's search any smaller.
  const less = forget(store, keyOf(store.tests[0].idea))
  assert.deepEqual([less.ideas, less.tests.length], [31, 19])
  assert.deepEqual(decodeFlex(JSON.stringify(store)), store)
})

test('damaged saved data is dropped instead of crashing the screen', () => {
  assert.deepEqual(decodeFlex(null), emptyFlex)
  assert.deepEqual(decodeFlex('{'), emptyFlex)
  assert.deepEqual(decodeFlex('{"ideas":"3"}'), emptyFlex)
  const store = remember(emptyFlex, dip, appraisal(), 1000)
  const [good] = store.tests
  const bad = [
    { ...good, netPct: 'lots' },
    { ...good, idea: { ...good.idea, buy: [{ kind: 'hunch' }] } },
    { ...good, idea: { ...good.idea, every: 3 } },
  ]
  const mixed = decodeFlex(JSON.stringify({ ...store, tests: [...bad, good] }))
  assert.deepEqual(mixed, store)
})

test('the price line breaks where a coin had no price', () => {
  const plot = pricePlot([10, 20, null, null, 15, 12], 112, 128)
  assert.equal(plot.path, 'M6.0 114.0L26.0 14.0M86.0 64.0L106.0 94.0')
  assert.deepEqual([plot.low, plot.high, plot.x(5), plot.y(20)], [10, 20, 106, 14])
  assert.ok(!pricePlot([5, 5], 100, 100).path.includes('NaN'))
  // A trade between two daily prices can be higher or lower than both, and still fits.
  const wider = pricePlot([10, 20], 112, 128, [8, 25])
  assert.deepEqual([wider.low, wider.high, wider.y(25), wider.y(8)], [8, 25, 14, 114])
  assert.equal(markers([[10, 20]], true, 5), 'M10.0 22.0L5.0 31.0L15.0 31.0Z')
  assert.equal(markers([[10, 20]], false, 5), 'M10.0 18.0L5.0 9.0L15.0 9.0Z')
})

test('a test is sent as settings only, and refusals keep their reason', async () => {
  const original = globalThis.fetch
  const sent: { url: string; body: unknown }[] = []
  let answer = Response.json({ message: 'There are no practice prices for 2020.' }, { status: 409 })
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })
    return answer
  }) as typeof fetch
  try {
    const refused = (message: RegExp) => (e: unknown) =>
      e instanceof FlexRefused && message.test(e.message)
    await assert.rejects(sendFlex('http://pc:1', dip.idea, 4), refused(/no practice prices/))
    assert.deepEqual(sent, [
      { url: 'http://pc:1/v1/quant/flex', body: { strategy: dip.idea, ideas: 4 } },
    ])
    answer = Response.json({ error: 'busy' }, { status: 429 })
    await assert.rejects(sendFlex('http://pc:1', dip.idea, 1), refused(/still running/))
    answer = Response.json({}, { status: 503 })
    await assert.rejects(sendFlex('http://pc:1', dip.idea, 1), /responded 503/)
    answer = Response.json({ from: 1 })
    await assert.rejects(sendFlex('http://pc:1', dip.idea, 1), /Invalid Quant Lab data/)
    await assert.rejects(sendFlex(undefined, dip.idea, 1), /Missing API address/)
  } finally {
    globalThis.fetch = original
  }
  assert.equal(parseInfo({ ready: false }), null)
  assert.throws(() => parseInfo({ ready: true }))
})
