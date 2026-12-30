// Official dates for 2027, typed in from the sources below on 30 December 2026. Publishers set them
// about a year ahead and rarely move one. The list ends in December 2027 and needs the next year's
// dates then. `calendar.test.ts` checks the count and the weekdays.

type Schedule = {
  kind: string
  title: string
  why: string
  /** Eastern time. */
  time: string
  source: string
  url: string
  /** Month and day in 2027. */
  days: string
}

const schedules: Schedule[] = [
  {
    // federalreserve.gov, updated 9 December 2026. The second day of each meeting. The meeting of
    // 26 and 27 October is about strategy and ends without a decision.
    kind: 'us-rate',
    title: 'US interest rate decision',
    why: 'The Federal Reserve sets the rate that US loans and savings follow.',
    time: '2:00 p.m.',
    source: 'Federal Reserve',
    url: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm',
    days: '01-27 03-17 04-28 06-09 07-28 09-15 11-17',
  },
  {
    // The Bank of Canada's 2027 schedule, checked against two other listings of it.
    kind: 'ca-rate',
    title: 'Canada interest rate decision',
    why: 'The Bank of Canada sets the rate that Canadian loans and savings follow.',
    time: '9:45 a.m.',
    source: 'Bank of Canada',
    url: 'https://www.bankofcanada.ca/core-functions/monetary-policy/key-interest-rate/',
    days: '01-27 03-03 04-28 06-02 07-21 09-08 10-27 12-08',
  },
  // The White House list of principal economic indicators for 2027, page 4, and page 3 for growth.
  {
    kind: 'us-jobs',
    title: 'US jobs report',
    why: 'How many jobs employers added last month, and the unemployment rate.',
    time: '8:30 a.m.',
    source: 'Bureau of Labor Statistics',
    url: 'https://www.bls.gov/schedule/news_release/empsit.htm',
    days: '01-08 02-05 03-05 04-02 05-07 06-04 07-02 08-06 09-03 10-08 11-05 12-03',
  },
  {
    kind: 'us-inflation',
    title: 'US inflation',
    why: 'How much consumer prices rose last month. The Federal Reserve watches this closely.',
    time: '8:30 a.m.',
    source: 'Bureau of Labor Statistics',
    url: 'https://www.bls.gov/schedule/news_release/cpi.htm',
    days: '01-13 02-11 03-10 04-13 05-12 06-10 07-14 08-11 09-14 10-14 11-10 12-10',
  },
  {
    kind: 'us-growth',
    title: 'US economic growth',
    why: 'The first estimate of how much the economy grew in the last quarter.',
    time: '8:30 a.m.',
    source: 'Bureau of Economic Analysis',
    url: 'https://www.bea.gov/news/schedule',
    days: '01-28 04-29 07-29 10-28',
  },
]

export const releases = schedules
  .flatMap(({ days, ...rest }) => days.split(' ').map((day) => ({ ...rest, date: `2027-${day}` })))
  .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
