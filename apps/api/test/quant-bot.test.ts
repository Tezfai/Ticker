import assert from 'node:assert/strict'
import fs, {
  appendFileSync,
  chmodSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { parsePaper, runOf } from '../../mobile/src/quant.ts'
import { type BotView, type Command, createBot } from '../src/quant/bot.js'
import { inventedMarkets } from '../src/quant/controls.js'
import type { Quote, Series } from '../src/quant/history.js'
import type { Book, Kraken } from '../src/quant/kraken.js'
import { costs, hour, plan, universe } from '../src/quant/plan.js'
import { replay } from '../src/quant/replay.js'
import { codePrint } from '../src/quant/report.js'
import { type RuleId, ruleFor } from '../src/quant/rules.js'
import { save } from '../src/quant/store.js'

// The real bot waits for the disk after every line. These tests save thousands and survive no
// power cut, so they skip the wait.
fs.fsyncSync = () => {}
syncBuiltinESMExports()

const root = mkdtempSync(join(tmpdir(), 'quant-bot-'))
after(() => rmSync(root, { recursive: true, force: true }))

type Live = Exclude<BotView, { status: 'idle' | 'damaged' }>

/** A folder in which every rule has already been tested and rejected. */
function tested(code = codePrint()) {
  const folder = mkdtempSync(join(root, 'run-'))
  const strategies = (['breakout', 'rebound', 'shorts'] as const).map((id) => ({
    id,
    trial: 'T01',
    version: 1,
    verdict: 'rejected',
    reason: 'It lost money after costs.',
    result: { trades: 520, days: 1040, maxDrawdownPct: 11 },
  }))
  save(join(folder, 'reports', 'latest.json'), '{"run":"r1"}')
  save(
    join(folder, 'reports', 'r1', 'report.json'),
    JSON.stringify({ run: 'r1', prints: { code }, strategies }),
  )
  return folder
}

/** Kraken as the bot sees it, answering from invented hourly history. */
function market(all: Series[]) {
  const state = { down: false, noBook: false, listed: new Set(all.map((s) => s.symbol)), at: 0 }
  const find = (symbol: string) => {
    if (state.down) throw new Error('Kraken could not be reached')
    const s = all.find((x) => x.symbol === symbol)
    if (!s) throw new Error('Unknown contract')
    return s
  }
  const index = (s: Series) => Math.floor((state.at - s.start) / hour)
  const kraken = {
    async quotes(symbol: string, from: number, to: number) {
      const s = find(symbol)
      const rows: Quote[] = []
      for (let i = 0; i < s.bid.length; i++) {
        const at = s.start + i * hour - 300
        if (at < from || at >= to || !(s.bid[i] > 0)) continue
        rows.push({ at, bid: s.bid[i], ask: s.ask[i], buy: s.ask[i], sell: s.bid[i], fresh: true })
      }
      return rows
    },
    async recentRates(symbol: string, from: number) {
      const s = find(symbol)
      return Array.from(s.rate, (relative, i) => ({
        at: s.start + i * hour,
        relative,
        absolute: s.funding[i],
      })).filter((r) => r.at >= from && r.at <= state.at)
    },
    async book(symbol: string): Promise<Book> {
      const s = find(symbol)
      if (state.noBook) throw new Error('No order book')
      const i = index(s)
      return { at: s.fillAt[i], bids: [[s.fillBid[i], 1e9]], asks: [[s.fillAsk[i], 1e9]] }
    },
    async ticks() {
      if (state.down) throw new Error('Kraken could not be reached')
      const prices = new Map(
        all
          .filter((s) => state.listed.has(s.symbol))
          .map((s) => [s.symbol, { bid: s.bid[index(s)], ask: s.ask[index(s)] }]),
      )
      return { at: state.at, prices }
    },
  }
  return { state, kraken: kraken as unknown as Kraken }
}

/** Fills at the best price, so the backtest and the order book quote the same number. */
const simple = (seed: number, days: number, planted = 0) => {
  const all = inventedMarkets(seed, days, planted)
  for (const s of all) {
    s.buy.set(s.fillAsk)
    s.sell.set(s.fillBid)
  }
  return all
}

const t0 = plan.from + 10 * 86400
function desk(
  options: {
    all?: Series[]
    folder?: string
    at?: number
    patience?: number
    /** Change how the invented exchange answers. */
    alter?: (kraken: Kraken, state: ReturnType<typeof market>['state']) => void
  } = {},
) {
  const all = options.all ?? simple(5, 40)
  const folder = options.folder ?? tested()
  const { state, kraken } = market(all)
  options.alter?.(kraken, state)
  state.at = options.at ?? t0 + 100
  const messages: string[] = []
  const open = () =>
    createBot({
      folder,
      kraken,
      clock: () => state.at * 1000,
      say: (m) => messages.push(m),
      patience: options.patience,
    })
  const bot = open()
  return {
    all,
    folder,
    state,
    bot,
    open,
    messages,
    view: async () => (await bot.view()) as Live,
    async send(command: Command) {
      await bot.command(command)
      await bot.pump()
    },
    async goto(at: number) {
      state.at = at
      await bot.pump()
    },
    log: () =>
      readFileSync(
        join(
          folder,
          'paper',
          `${new Date(options.at ?? (t0 + 100) * 1000).toISOString().slice(0, 10)}-1`,
          'log.jsonl',
        ),
        'utf8',
      )
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
  }
}
/** Sharp enough for the dip rule, with prices flat around it. */
function dipAt(all: Series[], symbol: string, at: number, factor = 0.9) {
  const s = all.find((x) => x.symbol === symbol)
  if (!s) throw new Error('Unknown coin')
  const i = (at - s.start) / hour
  for (let k = i; k < s.bid.length; k++)
    for (const key of ['bid', 'ask', 'fillBid', 'fillAsk', 'buy', 'sell'] as const)
      s[key][k] *= factor
}
/** No surprises: every coin barely moves unless a test says so. */
const calm = (days = 40) => {
  const all = simple(5, days)
  for (const s of all)
    for (let i = 0; i < s.bid.length; i++) {
      const price = 100 * (1 + (i % 2 ? 0.0005 : -0.0005))
      s.bid[i] = s.fillBid[i] = s.sell[i] = price * 0.9999
      s.ask[i] = s.fillAsk[i] = s.buy[i] = price * 1.0001
      s.funding[i] = s.rate[i] = 0
    }
  return all
}
const start = (rule: RuleId, days: 30 | 90 | 180 | 365 = 30): Command => ({
  action: 'start',
  rule,
  days,
})

for (const id of ['rebound', 'breakout', 'shorts'] as const)
  test(`the live bot makes exactly the trades the backtest makes: ${id}`, async () => {
    const all = simple(id === 'shorts' ? 8 : 5, 40)
    const hours = 24 * 5
    const d = desk({ all })
    await d.send(start(id, 90))
    for (let k = 1; k <= hours; k++) await d.goto(t0 + k * hour + 95)
    const live = await d.view()
    const rule = ruleFor(id)
    assert.ok(rule)
    // One more hour, because the replay places no orders at its final check.
    const past = replay(rule, all, t0, t0 + (hours + 1) * hour, costs)
    assert.ok(past.trades.length >= 3, `${id} made ${past.trades.length} trades`)
    assert.equal(live.totals.trades, past.trades.length)
    const facts = (t: {
      quantity: number
      openedAt: number
      closedAt: number
      entry: number
      exit: number
      net: number
      funding: number
    }) =>
      [t.quantity, t.openedAt, t.closedAt, t.entry, t.exit, t.net, t.funding].map((n) =>
        n.toFixed(8),
      )
    assert.deepEqual(live.trades.map(facts), past.trades.slice(-40).reverse().map(facts))
    assert.equal(live.missed, 0)
    assert.equal(live.checks, hours + 1)
  })

test('a run needs a tested, unchanged strategy and only one can be active', async () => {
  const empty = desk({ folder: mkdtempSync(join(root, 'empty-')) })
  await assert.rejects(empty.send(start('rebound')), /Test this strategy on past prices first/)
  const stale = desk({ folder: tested('older-code') })
  await assert.rejects(stale.send(start('rebound')), /rules changed after the last test/)
  const d = desk({ all: calm() })
  assert.deepEqual(await d.bot.view(), { status: 'idle' })
  await assert.rejects(d.send({ action: 'stop' }), /No paper run is active/)
  await d.send(start('rebound', 90))
  await assert.rejects(d.send(start('breakout')), /already active/)
  const [first] = d.log()
  assert.equal(first.type, 'start')
  assert.equal(first.evidence.verdict, 'rejected')
  assert.equal(first.expires - first.at, 90 * 86400)
  assert.equal(first.limits.lossPct, 0.5)
  assert.equal(first.coins.length, universe.length)
})

test('an order is saved before its fill, and repeats within the hour change nothing', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  await d.goto(t0 + hour + 95)
  const types = d.log().map((e) => e.type)
  assert.deepEqual(types, ['start', 'check', 'check', 'order', 'fill'])
  const v = await d.view()
  assert.equal(v.positions[0].coin, 'ETH')
  assert.match(v.positions[0].why, /^Fell 9\.9% in an hour/)
  assert.ok(v.positions[0].risk <= 50)
  await d.goto(t0 + hour + 130)
  await d.goto(t0 + hour + 1700)
  assert.equal(d.log().length, 5)
  assert.equal(v.watch.length, universe.length - 1)
  assert.match(v.activity[0].text, /^Bought .* ETH at \$/)
})

test('a restart rebuilds the same account from the log', async () => {
  const d = desk()
  await d.send(start('rebound'))
  for (let k = 1; k <= 60; k++) await d.goto(t0 + k * hour + 95)
  const before = await d.view()
  const again = d.open()
  again.begin(1e9)
  await again.pump()
  const rebuilt = (await again.view()) as Live
  await again.close()
  assert.ok(before.totals.trades > 0)
  assert.deepEqual(rebuilt, before)
})

test('hours are only checked on time, and lost ones are recorded instead of filled in', async () => {
  const all = calm()
  // A signal appears while the bot is away.
  dipAt(all, 'PF_ETHUSD', t0 + 2 * hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  await d.goto(t0 + hour + 30)
  assert.equal((await d.view()).checks, 1, 'closing quotes are not complete yet')
  await d.goto(t0 + hour + 1700)
  d.state.down = true
  await d.goto(t0 + 2 * hour + 1700)
  assert.equal((await d.view()).missed, 0, 'this hour can still be checked')
  await d.goto(t0 + 2 * hour + 1900)
  assert.equal((await d.view()).checks, 2, 'too late to act on this hour')
  assert.equal((await d.view()).missed, 1, 'a lost hour shows at once')
  d.state.down = false
  await d.goto(t0 + 4 * hour + 95)
  const v = await d.view()
  assert.equal(v.missed, 2)
  assert.equal(d.log().find((e) => e.type === 'missed').hours, 2)
  assert.equal(v.positions.length, 0)
  assert.equal(v.halted, 'silence')
})

test('two hours of silence halts new trades until the operator returns, but exits still work', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  dipAt(all, 'PF_SOLUSD', t0 + 7 * hour)
  dipAt(all, 'PF_ADAUSD', t0 + 9 * hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  await d.goto(t0 + hour + 95)
  assert.equal((await d.view()).positions.length, 1)
  // Off for five hours, back in the middle of an hour.
  await d.goto(t0 + 6 * hour + 2400)
  assert.equal((await d.view()).halted, 'silence')
  await assert.rejects(d.send({ action: 'resume' }), /Prices are still missing/)
  await d.goto(t0 + 7 * hour + 95)
  let v = await d.view()
  assert.equal(v.totals.trades, 1, 'the overdue exit went through')
  assert.equal(v.positions.length, 0, 'the new signal was refused')
  assert.equal(v.refused['Halted after a silence'], 1)
  assert.equal(v.status, 'paused')
  await d.send({ action: 'resume' })
  await d.goto(t0 + 8 * hour + 95)
  await d.goto(t0 + 9 * hour + 95)
  v = await d.view()
  assert.equal(v.status, 'running')
  assert.deepEqual(
    v.positions.map((p) => p.coin),
    ['ADA'],
  )
})

test('stopping new trades cancels waiting entries, keeps exits and needs clearance', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  dipAt(all, 'PF_SOLUSD', t0 + 2 * hour)
  dipAt(all, 'PF_ADAUSD', t0 + 3 * hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  await d.goto(t0 + hour + 95)
  d.state.noBook = true
  await d.goto(t0 + 2 * hour + 95)
  let v = await d.view()
  assert.equal(v.waiting.length, 1, 'no order book, so the entry waits')
  assert.equal(v.trouble?.text, 'No order book')
  await d.bot.command({ action: 'stop' })
  v = await d.view()
  assert.equal(v.waiting.length, 0)
  assert.equal(v.stopped, true)
  assert.equal(v.positions.length, 1)
  d.state.noBook = false
  await d.goto(t0 + 3 * hour + 95)
  assert.equal((await d.view()).refused['Emergency stop'], 1)
  await d.goto(t0 + 4 * hour + 95)
  await d.goto(t0 + 5 * hour + 95)
  assert.equal((await d.view()).totals.trades, 1)
  await d.send({ action: 'allow' })
  assert.equal((await d.view()).status, 'running')
  await assert.rejects(d.send({ action: 'allow' }), /not stopped/)
})

test('an entry that cannot be filled in half an hour is dropped', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  d.state.noBook = true
  await d.goto(t0 + hour + 95)
  await d.goto(t0 + hour + 1750)
  assert.equal((await d.view()).waiting.length, 1)
  d.state.noBook = false
  await d.goto(t0 + hour + 1850)
  const v = await d.view()
  assert.equal(v.waiting.length + v.positions.length, 0)
  assert.match(v.activity[0].text, /ETH order cancelled\. Took too long to fill/)
})

test('a failed download records nothing and is retried', async () => {
  const d = desk({ all: calm() })
  await d.send(start('rebound'))
  d.state.down = true
  await d.goto(t0 + hour + 95)
  assert.equal(d.log().length, 2)
  assert.equal((await d.view()).trouble?.text, 'Kraken could not be reached')
  await d.goto(t0 + hour + 125)
  assert.equal(d.messages.length, 1, 'the same problem is reported once')
  d.state.down = false
  await d.goto(t0 + hour + 155)
  const v = await d.view()
  assert.equal(v.checks, 2)
  assert.equal(v.trouble, null)
})

test('ending a run closes its positions at live prices, then finishes', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  await d.goto(t0 + hour + 95)
  d.state.at += 60
  await d.send({ action: 'end' })
  const v = await d.view()
  assert.equal(v.status, 'finished')
  assert.equal(v.trades[0].reason, 'Run ended')
  assert.ok(Math.abs(v.equity - v.start - v.trades[0].net) < 1e-6)
  await assert.rejects(d.send({ action: 'stop' }), /No paper run is active/)
  await d.send(start('breakout'))
  assert.equal((await d.view()).run, `${v.run.slice(0, -1)}2`, 'the finished run is kept')
})

test('hours lost just before a run ends stay in its final record', async () => {
  const d = desk({ all: calm() })
  await d.send(start('rebound'))
  await d.goto(t0 + hour + 95)
  await d.goto(t0 + 9 * hour + 2400)
  assert.equal((await d.view()).missed, 8)
  await d.send({ action: 'end' })
  assert.equal((await d.view()).status, 'finished')
  d.state.at += 5 * 86400
  assert.equal((await d.view()).missed, 8)
})

test('the chart always ends at the value shown above it', async () => {
  const all = simple(5, 40)
  const d = desk({ all })
  await d.send(start('rebound'))
  for (let k = 1; k <= 60; k++) await d.goto(t0 + k * hour + 95)
  // Between checks the value follows live prices, and so does the last point.
  const held = await d.view()
  const last = held.curve.at(-1)
  assert.deepEqual(last?.slice(0, 2), [held.valuedAt, held.equity])
  assert.equal(held.valuedAt, t0 + 60 * hour + 95)
  assert.ok(Math.abs((last?.[2] ?? 0) / held.start - 1 - held.comparatorPct / 100) < 1e-9)
  d.state.at += 30
  await d.send({ action: 'end' })
  const v = await d.view()
  assert.equal(v.status, 'finished')
  assert.deepEqual(v.curve.at(-1)?.slice(0, 2), [v.valuedAt, v.equity])
  // Without live prices everything falls back to the last hourly check together.
  const cut = desk({ all: simple(5, 40) })
  await cut.send(start('rebound'))
  await cut.goto(t0 + hour + 95)
  cut.state.down = true
  cut.state.at += 600
  const old = await cut.view()
  assert.equal(old.valuedAt, t0 + hour)
  assert.equal(old.curve.length, 2)
})

test('a refusal that repeats every hour is listed once a day and logged every time', async () => {
  const all = calm()
  const bitcoin = all.find((s) => s.symbol === 'PF_XBTUSD')
  assert.ok(bitcoin)
  // Rises every hour once new trades are stopped, so the breakout rule keeps asking to buy it.
  const from = (t0 - bitcoin.start) / hour + 1
  for (let i = from; i < bitcoin.bid.length; i++)
    for (const key of ['bid', 'ask', 'fillBid', 'fillAsk', 'buy', 'sell'] as const)
      bitcoin[key][i] *= 1 + (i - from + 1) * 0.004
  const d = desk({ all })
  await d.send(start('breakout'))
  await d.send({ action: 'stop' })
  for (let k = 1; k <= 30; k++) await d.goto(t0 + k * hour + 95)
  const v = await d.view()
  const said = v.activity.filter((a) => a.text === 'BTC signal skipped. Emergency stop.')
  const saved = d.log().filter((e) => e.type === 'veto')
  assert.equal(saved.length, 30)
  assert.equal(v.refused['Emergency stop'], saved.length)
  assert.equal(said.length, 2)
  assert.ok(said[0].at - said[1].at >= 86400)
})

test('the app can read every state the bot reports', async () => {
  const seen = async (d: ReturnType<typeof desk>) =>
    parsePaper(JSON.parse(JSON.stringify(await d.bot.view())))
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  dipAt(all, 'PF_SOLUSD', t0 + 2 * hour)
  const d = desk({ all })
  assert.deepEqual(await seen(d), { status: 'idle' })
  await d.send(start('rebound'))
  assert.equal((await seen(d)).status, 'running')
  await d.goto(t0 + hour + 95)
  d.state.noBook = true
  await d.goto(t0 + 2 * hour + 95)
  const busy = runOf(await seen(d))
  assert.equal(busy?.positions[0].coin, 'ETH')
  assert.equal(busy?.waiting[0].coin, 'SOL')
  assert.equal(busy?.trouble?.text, 'No order book')
  d.state.noBook = false
  await d.send({ action: 'stop' })
  assert.equal((await seen(d)).status, 'paused')
  await d.goto(t0 + 6 * hour + 95)
  assert.equal(runOf(await seen(d))?.trades[0].reason, 'Four hours up')
  await d.send({ action: 'end' })
  assert.equal((await seen(d)).status, 'finished')
})

test('a run ends by itself on its expiry date', async () => {
  const all = calm(50)
  const d = desk({ all })
  await d.send(start('rebound'))
  await d.goto(t0 + 30 * 86400 + 90)
  assert.notEqual((await d.view()).status, 'finished')
  await d.goto(t0 + 30 * 86400 + 101)
  assert.equal((await d.view()).status, 'finished')
})

test('two servers sharing a folder never record the same hour twice', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  const other = d.open()
  other.begin(1e9)
  await other.pump()
  d.state.at = t0 + hour + 95
  await Promise.all([d.bot.pump(), other.pump()])
  await Promise.all([d.bot.pump(), other.pump()])
  await other.close()
  assert.deepEqual(
    d.log().map((e) => e.type),
    ['start', 'check', 'check', 'order', 'fill'],
  )
})

test('an unfinished last line is dropped, and any other damage stops the bot', async () => {
  const d = desk({ all: calm() })
  await d.send(start('rebound'))
  const run = (await d.view()).run
  const reopen = async (alter: (file: string) => void) => {
    const folder = mkdtempSync(join(root, 'copy-'))
    cpSync(d.folder, folder, { recursive: true })
    alter(join(folder, 'paper', run, 'log.jsonl'))
    const copy = desk({ all: d.all, folder })
    copy.bot.begin(1e9)
    await copy.bot.pump()
    await copy.bot.close()
    return copy
  }
  const torn = await reopen((file) => appendFileSync(file, '{"t":"2023-06-11T01:0'))
  assert.equal((await torn.view()).status, 'running')
  const broken = await reopen((file) =>
    writeFileSync(file, readFileSync(file, 'utf8').replace('"type":"check"', '"type":che')),
  )
  assert.deepEqual(await broken.bot.view(), { status: 'damaged' })
  await assert.rejects(broken.send(start('rebound')), /damaged/)
  await broken.bot.pump()
  assert.equal(broken.messages.length, 1, 'the damage is reported once')
  // Repairing the file is enough. Moving the folder away starts over.
  const file = join(broken.folder, 'paper', run, 'log.jsonl')
  writeFileSync(file, readFileSync(file, 'utf8').replace('"type":che', '"type":"check"'))
  await broken.bot.pump()
  assert.equal((await broken.view()).status, 'running')
  renameSync(join(broken.folder, 'paper'), join(broken.folder, 'old-paper'))
  await broken.bot.pump()
  assert.deepEqual(await broken.bot.view(), { status: 'idle' })
})

test('nothing counts until it is saved, and a locked log is tried again', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  const d = desk({ all })
  await d.send(start('rebound'))
  const file = join(d.folder, 'paper', (await d.view()).run, 'log.jsonl')
  chmodSync(file, 0o444)
  await d.goto(t0 + hour + 95)
  const held = await d.view()
  assert.equal(held.trouble?.text, 'The log could not be saved')
  assert.equal(held.checks, 1)
  assert.equal(held.positions.length, 0)
  assert.match(d.messages[0], /log\.jsonl/, 'the terminal still gets the whole story')
  chmodSync(file, 0o644)
  await d.goto(t0 + hour + 125)
  assert.deepEqual(
    d.log().map((e) => e.type),
    ['start', 'check', 'check', 'order', 'fill'],
  )
  assert.equal((await d.view()).trouble, null)
})

test('a damaged pointer to the current run stops the bot and not the whole server', async () => {
  for (const content of ['', '{"run":', '{}']) {
    const folder = tested()
    save(join(folder, 'paper', 'latest.json'), content)
    const d = desk({ all: calm(), folder })
    assert.doesNotThrow(() => d.bot.begin(1e9), content)
    await d.bot.pump()
    await d.bot.close()
    assert.deepEqual(await d.bot.view(), { status: 'damaged' }, content)
    await assert.rejects(d.send(start('rebound')), /damaged/)
    assert.equal(readFileSync(join(folder, 'paper', 'latest.json'), 'utf8'), content)
  }
})

test('the page shows the last check when live prices are slow, and asks only once', async () => {
  let asked = 0
  let silent = false
  const d = desk({
    all: calm(),
    patience: 20,
    alter: (kraken) => {
      const answer = kraken.ticks
      kraken.ticks = () => {
        asked++
        return silent ? new Promise(() => {}) : answer()
      }
    },
  })
  await d.send(start('rebound'))
  silent = true
  d.state.at += 60
  asked = 0
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, 2000, null)
  })
  const views = await Promise.race([Promise.all([d.view(), d.view()]), late])
  clearTimeout(timer)
  assert.ok(views, 'the page must not wait for the exchange')
  assert.equal(views[0].status, 'running')
  assert.equal(views[0].valuedAt, t0)
  assert.equal(asked, 1)
})

test('a sale just after the hour does not leave unfinished prices for the next check', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  dipAt(all, 'PF_SOLUSD', t0 + 6 * hour)
  const d = desk({
    all,
    // The last quote of an hour appears a minute after it closes.
    alter: (kraken, state) => {
      const answer = kraken.quotes
      kraken.quotes = async (symbol, from, to) =>
        (await answer(symbol, from, to)).filter((q) => q.at + 300 + 60 <= state.at)
    },
  })
  await d.send(start('rebound'))
  for (let k = 1; k <= 4; k++) await d.goto(t0 + k * hour + 95)
  d.state.noBook = true
  await d.goto(t0 + 5 * hour + 95)
  assert.equal((await d.view()).positions[0].leaving, true, 'the sale has to wait')
  d.state.noBook = false
  await d.goto(t0 + 6 * hour + 20)
  assert.equal((await d.view()).totals.trades, 1)
  await d.goto(t0 + 6 * hour + 95)
  const v = await d.view()
  assert.equal(v.checks, 7)
  assert.deepEqual(
    v.positions.map((p) => p.coin),
    ['SOL'],
  )
})

test('a held coin that Kraken withdraws is closed at its last bid after a day', async () => {
  const all = calm()
  dipAt(all, 'PF_ETHUSD', t0 + hour)
  const ether = all.find((s) => s.symbol === 'PF_ETHUSD')
  assert.ok(ether)
  const last = (t0 + hour - ether.start) / hour
  for (const key of ['bid', 'ask', 'fillBid', 'fillAsk', 'buy', 'sell'] as const)
    ether[key].fill(Number.NaN, last + 1)
  const d = desk({ all })
  await d.send(start('rebound'))
  await d.goto(t0 + hour + 95)
  assert.equal((await d.view()).positions[0].coin, 'ETH')
  d.state.listed.delete('PF_ETHUSD')
  for (let k = 2; k <= 24; k++) await d.goto(t0 + k * hour + 95)
  assert.equal((await d.view()).positions.length, 1, 'a gap could still be an outage')
  await d.goto(t0 + 25 * hour + 95)
  const v = await d.view()
  assert.equal(v.positions.length, 0)
  assert.equal(v.trades[0].reason, 'Contract ended')
  assert.equal(v.trades[0].exit, ether.bid[last])
  assert.equal(v.missed, 0, 'the other coins were checked every hour')
})

test('a run started on other code is halted for good and can only be ended', async () => {
  const d = desk({ all: calm() })
  await d.send(start('rebound'))
  const run = (await d.view()).run
  const folder = mkdtempSync(join(root, 'code-'))
  cpSync(d.folder, folder, { recursive: true })
  const file = join(folder, 'paper', run, 'log.jsonl')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/"code":"[0-9a-f]+"/, '"code":"0123"'))
  const later = desk({ all: d.all, folder })
  later.bot.begin(1e9)
  await later.bot.pump()
  await later.bot.close()
  assert.equal((await later.view()).halted, 'changed')
  await assert.rejects(later.send({ action: 'resume' }), /End this run and start a new one/)
  await later.send({ action: 'end' })
  assert.equal((await later.view()).status, 'finished')
})
