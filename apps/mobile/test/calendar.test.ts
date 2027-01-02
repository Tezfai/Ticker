import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  agenda,
  awayText,
  byMonth,
  type Calendar,
  localDay,
  ownDates,
  parseCalendar,
  rangeText,
} from '../src/calendar'
import { readRecord } from '../src/sessionStore'
import { createThesis, type Thesis } from '../src/theses'

const today = '2027-01-26'
const both = ['Finnhub', 'Alpha Vantage']
const release = {
  kind: 'us-rate',
  title: 'US interest rate decision',
  why: 'Sets a rate.',
  date: '2027-01-27',
  time: '2:00 p.m.',
  source: 'Federal Reserve',
  url: 'https://www.federalreserve.gov/x',
}
const calendar: Calendar = {
  companies: [
    { symbol: 'AAPL', from: '2027-01-27', to: '2027-02-04', sources: both },
    { symbol: 'MSFT', from: '2027-01-25', to: '2027-01-27', sources: both },
    { symbol: 'RY.TRT', from: '2027-02-24', to: '2027-02-24', sources: ['Finnhub'] },
    { symbol: 'JPM', from: '2027-01-14', to: '2027-01-14', sources: both },
  ],
  releases: [release, { ...release, date: '2027-01-13' }],
  warming: false,
}

test('the reader sees own stocks with economic dates, soonest first and never the past', () => {
  const keys = (view: 'mine' | 'companies' | 'economy', mine: string[] = []) =>
    agenda(calendar, view, mine, today).map((x) => x.key)
  assert.deepEqual(keys('mine', ['RY.TRT', 'MSFT', 'JPM', 'bitcoin']), [
    'MSFT',
    'us-rate-2027-01-27',
    'RY.TRT',
  ])
  assert.deepEqual(keys('mine'), ['us-rate-2027-01-27'])
  assert.deepEqual(keys('companies'), ['MSFT', 'AAPL', 'RY.TRT'])
  assert.deepEqual(keys('economy', ['AAPL']), ['us-rate-2027-01-27'])
})

test('a range that has begun sits under today, and one source is named as such', () => {
  const [msft, , royal] = agenda(calendar, 'companies', [], today)
  assert.deepEqual([msft.date, msft.note], [today, 'MSFT · Jan 25–27'])
  assert.equal(royal.title, 'Royal Bank of Canada results')
  assert.equal(royal.note, 'RY · Estimate, one source')
})

test('each kind of economic event is explained once', () => {
  const later = { ...calendar, releases: [{ ...release, date: '2027-03-17' }, release] }
  const items = agenda(later, 'economy', [], today)
  assert.deepEqual(
    items.map((x) => [x.date, 'why' in x && x.why]),
    [
      ['2027-01-27', 'Sets a rate.'],
      ['2027-03-17', undefined],
    ],
  )
})

test('dates and distances read naturally', () => {
  assert.equal(rangeText('2027-01-27', '2027-01-27'), 'Jan 27')
  assert.equal(rangeText('2027-01-27', '2027-02-04'), 'Jan 27 – Feb 4')
  const away = (from: string, to = from) => awayText(from, to, today)
  assert.deepEqual(
    [away('2027-01-26'), away('2027-01-27'), away('2027-02-05')],
    ['Today', 'Tomorrow', 'In 10 days'],
  )
  assert.equal(away('2027-01-25', '2027-01-27'), 'Any day')
  assert.equal(away('2027-01-26', '2027-01-27'), 'Any day')
  // Over the change to summer time a day is still a day.
  assert.equal(awayText('2027-03-15', '2027-03-15', '2027-03-13'), 'In 2 days')
  assert.equal(localDay(new Date(2027, 0, 5, 23, 59).getTime()), '2027-01-05')
})

test('events are grouped under their month', () => {
  assert.deepEqual(
    byMonth(agenda(calendar, 'companies', [], today)).map((x) => [x.name, x.items.length]),
    [
      ['January 2027', 2],
      ['February 2027', 1],
    ],
  )
})

test('an unknown symbol, a backward range or an unsafe link is dropped', () => {
  const [aapl] = calendar.companies
  const read = parseCalendar({
    companies: [
      aapl,
      { ...aapl, symbol: 'NOPE' },
      { ...aapl, from: '2027-03-01' },
      { ...aapl, sources: [] },
      null,
    ],
    releases: [release, { ...release, url: 'http://example.com' }, { ...release, date: 'soon' }],
    warming: 'yes',
  })
  assert.deepEqual(read, { companies: [aapl], releases: [release], warming: false })
  assert.throws(() => parseCalendar({ companies: [] }))
})

const day = 86_400_000
const noon = new Date(2027, 0, 26, 12).getTime()
const thesis = (id: string, made: number, more: Partial<Thesis> = {}): Thesis => ({
  ...createThesis(
    {
      assetKind: 'USD',
      assetId: 'AAPL',
      symbol: 'AAPL',
      currency: 'USD',
      direction: 'bullish',
      horizon: '30d',
      disclosure: 'none',
      summary: 'Invented summary.',
      invalidation: 'Margins fall below 40%',
      entryPrice: 200,
      entryAt: new Date(made).toISOString(),
      entrySource: 'Finnhub',
    },
    id,
    made,
  ),
  ...more,
})

test('own theses show until their outcome is recorded, overdue ones first', () => {
  const items = ownDates(
    [
      thesis('later', noon - 20 * day),
      thesis('late', noon - 40 * day),
      thesis('now', noon - 30 * day),
      thesis('soon', noon - 30 * day + 3_600_000),
      thesis('hidden', noon - 40 * day, { hidden: true }),
      thesis('done', noon - 40 * day, {
        resolution: {
          resolvedAt: '2027-01-20T12:00:00.000Z',
          exitPrice: 1,
          exitAt: '2027-01-20T12:00:00.000Z',
          returnPct: 1,
          outcome: 'hit',
          reason: 'x',
        },
      }),
    ],
    [],
    null,
    noon,
  )
  const nothing: Calendar = { companies: [], releases: [], warming: false }
  const shown = agenda(nothing, 'mine', [], today, items)
  assert.deepEqual(
    shown.map((x) => [x.key, x.date, 'due' in x && x.due]),
    [
      ['thesis-late', today, true],
      ['thesis-now', today, true],
      ['thesis-soon', today, false],
      ['thesis-later', '2027-02-05', false],
    ],
  )
  assert.match(shown[0].note, /^Was due Jan 16\./)
  assert.equal(shown[2].title, 'Your Apple thesis ends')
  assert.equal(shown[2].note, 'Bullish over 30 days')
  // They belong to the reader, so the other two lists leave them out.
  assert.deepEqual(agenda(nothing, 'companies', [], today, items), [])
  assert.deepEqual(agenda(nothing, 'economy', [], today, items), [])
})

test('runs show their last day while they are open', () => {
  const run = (
    id: string,
    days: number,
    status: 'running' | 'waiting' | 'finished' | 'stopped',
  ) => ({
    id,
    name: `Run ${id}`,
    to: (noon + days * day) / 1000,
    status,
  })
  const runs = [
    run('a', 3, 'running'),
    run('b', 2, 'waiting'),
    run('c', 1, 'finished'),
    run('d', 1, 'stopped'),
    run('e', -1, 'running'),
  ]
  const items = ownDates([], runs, (noon + 9 * day) / 1000, noon)
  assert.deepEqual(
    items.map((x) => [x.key, x.date, x.title]),
    [
      ['run-a', '2027-01-29', 'Run a ends'],
      ['run-b', '2027-01-28', 'Run b ends'],
      ['paper', '2027-02-04', 'Paper bot run ends'],
    ],
  )
})

test('a list that can’t be read is never taken for an empty one', async () => {
  const decode = (raw: string | null) => (raw === null ? [] : JSON.parse(raw))
  const read = (getItem: () => Promise<string | null>) =>
    readRecord({ getItem }, 'key', 'theses', decode)
  assert.deepEqual(await read(async () => null), [])
  assert.deepEqual(await read(async () => '[1]'), [1])
  await assert.rejects(
    read(async () => {
      throw new Error('locked')
    }),
    { damaged: false },
  )
  await assert.rejects(
    read(async () => '[1'),
    { damaged: true },
  )
})
