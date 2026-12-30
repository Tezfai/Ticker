import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  agenda,
  awayText,
  byMonth,
  type Calendar,
  localDay,
  parseCalendar,
  rangeText,
} from '../src/calendar'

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
