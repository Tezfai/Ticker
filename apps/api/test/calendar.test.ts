import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createApi } from '../src/app.js'
import { alphaDays, createCalendar, finnhubDays, listings, nextReport } from '../src/calendar.js'
import { releases } from '../src/releases.js'
import { createResearch } from '../src/research.js'

const today = '2027-01-10'
const open = (...dates: string[]) => dates.map((date) => ({ date, reported: false }))

test('two sources that agree give a day, and a gap between them gives a range', () => {
  const both = ['Finnhub', 'Alpha Vantage']
  const read = (first: string, second?: string) => nextReport(open(first), second, today)
  assert.deepEqual(read('2027-01-21', '2027-01-21'), {
    from: '2027-01-21',
    to: '2027-01-21',
    sources: both,
  })
  assert.deepEqual(read('2027-02-04', '2027-01-27'), {
    from: '2027-01-27',
    to: '2027-02-04',
    sources: both,
  })
  assert.deepEqual(read('2027-02-23'), {
    from: '2027-02-23',
    to: '2027-02-23',
    sources: ['Finnhub'],
  })
  // Two different quarters are not one range.
  assert.deepEqual(read('2027-04-28', '2027-02-04')?.to, '2027-02-04')
  assert.deepEqual(nextReport([], '2027-02-04', today)?.sources, ['Alpha Vantage'])
  assert.equal(nextReport([], undefined, today), null)
})

test('a report that has happened gives way to the next one', () => {
  const days = [{ date: '2027-01-08', reported: true }, ...open('2027-04-13')]
  assert.equal(nextReport(days, '2027-01-12', today)?.from, '2027-04-13')
  assert.equal(nextReport(open('2027-01-08', '2027-04-13'), undefined, today)?.from, '2027-04-13')
  // Between the two dates it can still come any day, and on the day itself it stays listed.
  assert.deepEqual(nextReport(open('2027-01-08'), '2027-01-12', today)?.to, '2027-01-12')
  assert.equal(nextReport(open(today), undefined, today)?.from, today)
})

test('answers are read strictly, and a limit notice is not a calendar', () => {
  const raw = {
    earningsCalendar: [
      { symbol: 'AAPL', date: '2027-01-27', epsActual: null },
      { symbol: 'AAPL', date: '2026-10-28', epsActual: 1.9 },
      { symbol: 'MSFT', date: '2027-01-26' },
      { symbol: 'AAPL', date: 'soon' },
    ],
  }
  assert.deepEqual(finnhubDays(raw, ['AAPL']), [
    { date: '2027-01-27', reported: false },
    { date: '2026-10-28', reported: true },
  ])
  const csv = [
    'symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay',
    'AAPL,APPLE INC,2027-02-04,2026-12-31,2.94,USD,',
    'BRK-B,"BERKSHIRE HATHAWAY, INC",2027-02-27,2026-12-31,,USD,',
    'ZZZ,OTHER,2027-02-04,2026-12-31,,USD,',
    'V,VISA INC,,2026-12-31,,USD,',
  ].join('\r\n')
  assert.deepEqual(
    alphaDays(csv, ['AAPL', 'BRK.B', 'V']).map((x) => [x.ticker, x.date]),
    [
      ['AAPL', '2027-02-04'],
      ['BRK.B', '2027-02-27'],
    ],
  )
  assert.throws(() => alphaDays('{"Information":"limit"}', ['AAPL']))
})

test('Canadian National is looked up as CNI, not as the American CNR', () => {
  const ticker = (symbol: string) => listings.find((x) => x.symbol === symbol)?.ticker
  assert.equal(ticker('CNR.TRT'), 'CNI')
  assert.equal(ticker('RY.TRT'), 'RY')
  const homes = listings.filter((x) => x.home !== x.symbol).map((x) => x.home)
  assert.deepEqual(homes.sort(), [
    'BRK.A',
    'CNQ.TO',
    'CNR.TO',
    'ENB.TO',
    'RY.TO',
    'SHOP.TO',
    'TD.TO',
  ])
  assert.equal(listings.length, 30)
})

test('official dates are complete, sorted and never on a weekend', () => {
  const count = (kind: string) => releases.filter((x) => x.kind === kind).length
  assert.deepEqual(
    ['us-rate', 'ca-rate', 'us-jobs', 'us-inflation', 'us-growth'].map(count),
    [7, 8, 12, 12, 4],
  )
  for (const { date, url } of releases) {
    assert.ok(![0, 6].includes(new Date(date).getUTCDay()), date)
    assert.match(url, /^https:/)
  }
  // Both central banks decide on Wednesdays.
  assert.ok(releases.every((x) => !x.kind.endsWith('-rate') || new Date(x.date).getUTCDay() === 3))
  assert.deepEqual(
    releases.map((x) => x.date),
    releases.map((x) => x.date).sort(),
  )
})

test('the calendar fills in the background, downloads once a day and survives failures', async (t) => {
  let now = Date.parse('2027-01-10T15:00:00Z')
  let works = true
  const asked: string[] = []
  const calendar = createCalendar({
    pause: 0,
    clock: () => now,
    research: {
      reportDates: async (ticker) => {
        asked.push(ticker)
        if (!works || ticker === 'MSFT') throw new Error('secret-fixture')
        // Finnhub names Royal Bank's main listing, whichever ticker was asked for.
        const symbol = ticker === 'RY' ? 'RY.TO' : ticker
        return { earningsCalendar: [{ symbol, date: '2027-01-27', epsActual: null }] }
      },
      reportList: async () => {
        asked.push('all')
        return 'symbol,name,reportDate\nAAPL,APPLE INC,2027-02-04,2026-12-31,2,USD,'
      },
    },
  })
  const none = undefined
  const api = createApi(none, none, none, none, none, none, none, none, none, calendar)
  t.after(() => api.close())
  const read = async () => (await api.inject('/v1/calendar')).json()
  const first = await read()
  assert.deepEqual([first.companies, first.warming], [[], true])
  assert.equal(first.releases[0].date, '2027-01-13')
  const settle = async () => {
    for (let i = 0; i < 100 && (await read()).warming; i++) await wait(5)
    await wait(20)
  }
  await settle()
  const full = await read()
  assert.equal(asked.length, 31)
  assert.equal(full.companies.length, 29)
  assert.deepEqual(full.companies[0], {
    symbol: 'AAPL',
    from: '2027-01-27',
    to: '2027-02-04',
    sources: ['Finnhub', 'Alpha Vantage'],
  })
  assert.doesNotMatch(JSON.stringify(full), /secret-fixture|MSFT/)

  // Only the failed one again after an hour, everything after a day, and old answers last.
  now += 3_700_000
  await read()
  await wait(30)
  assert.deepEqual(asked.slice(31), ['MSFT'])
  now += 86_400_000
  works = false
  await read()
  for (let i = 0; i < 200 && asked.length < 63; i++) await wait(10)
  assert.equal(asked.length, 63)
  assert.equal((await read()).companies.length, 29)
  now += 14 * 86_400_000
  assert.equal((await read()).companies.length, 0)
})

test('date downloads keep to their own allowance and hide the key from the address', async () => {
  const urls: string[] = []
  const research = createResearch(
    { finn: 'fixture-key', alpha: 'a' },
    async (url, options) => {
      urls.push(String(url))
      if (String(url).includes('finnhub'))
        assert.equal(new Headers(options?.headers).get('X-Finnhub-Token'), 'fixture-key')
      return Response.json({ earningsCalendar: [] })
    },
    () => 1_800_000_000_000,
  )
  for (let i = 0; i < 20; i++) await research.reportDates('AAPL', '2027-01-01', '2027-02-01')
  await assert.rejects(research.reportDates('AAPL', '2027-01-01', '2027-02-01'))
  assert.equal(urls.length, 20)
  assert.doesNotMatch(urls.join(), /fixture-key/)
  assert.match(await research.reportList(), /earningsCalendar/)
  assert.match(urls[20], /function=EARNINGS_CALENDAR&horizon=3month/)
})
