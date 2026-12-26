import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { collect, mergeRates, parseArchive } from '../src/quant/collect.js'
import { bucket, type Rate } from '../src/quant/history.js'
import { createKraken } from '../src/quant/kraken.js'
import { hour, plan, universe } from '../src/quant/plan.js'
import { loadFunding, loadHistory, saveFunding } from '../src/quant/store.js'

const root = mkdtempSync(join(tmpdir(), 'quant-data-'))
after(() => rmSync(root, { recursive: true, force: true }))

// Ten days stand in for the practice period. The invented exchange has prices and funding on both
// sides of the line, so reaching past it would show.
const to = plan.from + 10 * 86400
const pageTwo = plan.firstQuote + 2000 * bucket
const [bitcoin, , , , , polygon] = universe
const withdrawnAt = plan.from + 5 * 86400

const priceAt = (at: number) => 100 + ((at / bucket) % 97)
const rateAt = (at: number): Rate => {
  const step = ((at / hour) % 11) - 5
  return { at, absolute: step / 100, relative: step / 1e6 }
}
const rates = (from: number, until: number) =>
  Array.from({ length: (until - from) / hour }, (_, i) => rateAt(from + i * hour))
const header = 'timestamp,tradeable,absolute_rate,relative_rate'
const row = (symbol: string, r: Rate) =>
  `${new Date(r.at * 1000).toISOString().slice(0, 19).replace('T', ' ')},${symbol},${r.absolute},${r.relative}`

const archive = join(root, 'exports')
mkdirSync(archive)
for (const { symbol } of universe) {
  const exported = rates(plan.from - 100 * 86400, plan.from + 6 * 86400)
  writeFileSync(
    join(archive, `${symbol}.csv`),
    [header, ...exported.map((r) => row(symbol, r))].join('\r\n'),
  )
}

function exchange() {
  const asked: { symbol: string; from: number; to: number }[] = []
  const kraken = createKraken(async (input) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/historical-funding-rates'))
      return Response.json({
        rates: rates(plan.from + 4 * 86400, to + 50 * hour).map((r) => ({
          timestamp: new Date(r.at * 1000).toISOString(),
          fundingRate: r.absolute,
          relativeFundingRate: r.relative,
        })),
      })
    const [from, last] = ['since', 'to'].map((key) => Number(url.searchParams.get(key)))
    const symbol = url.pathname.split('/').at(-2) ?? ''
    asked.push({ symbol, from, to: last })
    const timestamp: number[] = []
    for (let at = from; at <= last; at += bucket)
      if (symbol !== polygon.symbol || at < withdrawnAt) timestamp.push(at)
    // Kraken repeats the previous record when nothing changed. Here that falls between two pages.
    const prices = timestamp.map((at) => priceAt(at === pageTwo ? at - bucket : at))
    const column = (offset: number) => prices.map((p) => String(p + offset))
    return Response.json({
      result: {
        timestamp,
        data: {
          bid: { bestPrice: column(-0.01), slippage1k: column(-0.02) },
          ask: { bestPrice: column(0.01), slippage1k: column(0.02) },
        },
      },
    })
  })
  return { kraken, asked }
}

test('a download stops at the sealed period and joins both funding sources', async () => {
  const folder = join(root, 'practice')
  const { kraken, asked } = exchange()
  const manifest = await collect({ folder, kraken, to, archive })

  assert.equal(asked.length, universe.length * 2)
  assert.ok(
    asked.every((x) => x.to < to),
    'no price request may reach the sealed period',
  )
  const saved = loadFunding(folder, bitcoin.symbol)
  assert.deepEqual(saved, rates(plan.from - 100 * 86400, to), 'later funding was offered, not kept')

  const h = loadHistory(folder, to)
  assert.equal(h.quotes.at(-1)?.at, to - bucket)
  const [s] = h.all
  const i = 24
  const boundary = s.start + i * hour
  // The decision sees the record that ended on the hour. The order gets one that began after it.
  assert.equal(s.bid[i], priceAt(boundary - bucket) - 0.01)
  assert.equal(s.fillAt[i], boundary + 2 * bucket)
  assert.equal(s.buy[i], priceAt(boundary + bucket) + 0.02)

  const [first] = manifest.contracts
  assert.deepEqual([first.repeated, first.missingCloses, first.missingFills], [1, 0, 0])
  const gone = manifest.contracts.find((c) => c.symbol === polygon.symbol)
  assert.equal(gone?.lastAt, withdrawnAt - bucket)
  assert.equal(gone?.missingCloses, 0, 'hours after a contract is withdrawn are not gaps')
  assert.equal(gone?.hours, (withdrawnAt - plan.firstQuote) / hour + 1)

  saveFunding(folder, bitcoin.symbol, [...saved, rateAt(to)])
  assert.throws(() => loadHistory(folder, to), /past the test period/)
})

test('a wrong folder is noticed before downloading, and a missing archive is explained', async () => {
  const wrong = exchange()
  const folder = join(root, 'first')
  await assert.rejects(
    collect({ folder, kraken: wrong.kraken, to, archive: root }),
    /PF_XBTUSD\.csv is not in/,
  )
  assert.equal(wrong.asked.length, 0)
  await assert.rejects(collect({ folder, kraken: exchange().kraken, to }), /Use --funding/)
})

test('funding sources must agree, and a damaged archive is refused', () => {
  const [a, b, c] = rates(plan.from, plan.from + 3 * hour)
  assert.deepEqual(mergeRates([a, b], [b, c]), { rates: [a, b, c], shared: 1 })
  assert.throws(() => mergeRates([a, b], [{ ...b, relative: b.relative + 1e-9 }]), /disagree/)

  const { symbol } = bitcoin
  const read = (...lines: string[]) => parseArchive([header, ...lines].join('\n'), symbol)
  assert.deepEqual(read(row(symbol, a), row(symbol, b)), [a, b])
  const [time, name, absolute, relative] = row(symbol, a).split(',')
  for (const [why, lines] of Object.entries({
    'out of order': [row(symbol, b), row(symbol, a)],
    'another contract': [row(polygon.symbol, a)],
    'not on the hour': [row(symbol, { ...a, at: a.at + 60 })],
    'a blank dollar rate': [`${time},${name},,${relative}`],
    'a blank percentage rate': [`${time},${name},${absolute},`],
    'a missing column': [`${time},${name},${absolute}`],
  }))
    assert.throws(() => read(...lines), /Damaged funding archive row/, why)
  assert.throws(() => parseArchive(row(symbol, a), symbol), /Unexpected funding archive columns/)
})
