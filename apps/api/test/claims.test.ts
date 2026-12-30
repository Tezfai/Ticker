import assert from 'node:assert/strict'
import test from 'node:test'
import { checkClaim, type Figures } from '../src/claims.js'

// Invented figures for an invented company.
const figures: Figures = {
  price: 250,
  changePct: -2.4,
  changeOver: 'since the previous close',
  marketCap: 2.5e12,
  pe: 25,
  priceId: 'C1',
  annualId: 'C2',
  years: [
    { end: '2024-09-28', revenue: 320e9, netIncome: 64e9, grossProfit: 128e9, fcf: 70e9 },
    { end: '2025-09-27', revenue: 400e9, netIncome: 100e9, grossProfit: 180e9, fcf: 90e9 },
  ],
}
const verdict = (claim: string, f = figures) => {
  const found = checkClaim(claim, ['ACME', 'Acme'], f)
  return found ? found.supported : null
}

test('comparison words decide the verdict', () => {
  for (const [claim, expected] of [
    ['Acme revenue was above 300 billion last year', true],
    ['Acme revenue is more than $500B', false],
    ['Acme revenue is below $300 billion', false],
    ['Acme revenue is under $500 billion.', true],
    ['Acme revenue was at least $400B', true],
    ['Acme revenue was no more than $300B', false],
    ['Acme revenue is between $350B and $450B', true],
    ['Acme revenue is between $450B and $500B', false],
    ['Acme’s net margin is over 20%', true],
    ['Acme net margin is under 20%', false],
    ['Acme P/E is under 100', true],
    ['Acme P/E is above 30x', false],
    ['ACME is trading above $200', true],
    ['$ACME is below $200', false],
    ['Acme market cap is above $2 trillion', true],
    ['Acme revenue is above 100 thousand million', null],
  ] as const)
    assert.equal(verdict(claim), expected, claim)
})

test('plain figures allow for rounding and each word means its own figure', () => {
  for (const [claim, expected] of [
    ['Acme revenue is $400B', true],
    ['Acme revenue is about 405 billion', true],
    ['Acme revenue is $300B', false],
    ['Acme profit margin is 25%', true],
    ['Acme gross margin is 45%', true],
    ['Acme gross profit was $180 billion', true],
    ['Acme gross profit was $100 billion', false],
    ['Acme net income was $100 billion', true],
    ['Acme free cash flow was $90B', true],
    ['Acme trades at $250', true],
  ] as const)
    assert.equal(verdict(claim), expected, claim)
})

test('growth is measured against the year before and a named year is used', () => {
  for (const [claim, expected] of [
    ['Acme revenue grew 25%', true],
    ['Acme revenue grew more than 30%', false],
    ['Acme revenue fell last year', false],
    ['Acme net margin rose', true],
    ['Acme revenue was $320 billion in 2024', true],
    ['Acme revenue was $400 billion in FY24', false],
    ['Acme revenue grew 25% in fiscal 2025', true],
    ['Acme revenue grew in 2024', null],
    ['Acme revenue doubled', false],
    ['Acme revenue halved', false],
    ['Acme revenue was $320 billion in 2019', null],
    ['Acme is down 2.4% today', true],
    ['Acme is up today', false],
  ] as const)
    assert.equal(verdict(claim), expected, claim)
  assert.match(
    checkClaim('Acme revenue grew 25%', ['Acme'], figures)?.explanation ?? '',
    /2025-09-27/,
  )
})

test('a claim that is not fully understood gets no verdict', () => {
  for (const claim of [
    'Acme phone revenue was $200 billion',
    'Acme revenue was not above $300 billion',
    'Acme revenue doubled in the past 3 years',
    'Acme revenue has not doubled',
    'Acme quarterly revenue was $100 billion',
    'Acme earnings per share grew 25%',
    'Acme earnings were $8.98 a share',
    'Acme revenue is $400',
    'Acme made $5',
    'Acme earned $100 billion',
    'Acme was above $300 last year',
    'Acme revenue grew 25% in the past 3 years',
    'Acme revenue is higher than Globex revenue',
    'Acme revenue beat $300 billion and margin fell',
    'Acme is up $5 today',
    'Acme revenue is 400%',
    'Acme is a good company',
  ])
    assert.equal(verdict(claim), null, claim)
})

test('missing figures and unclear fiscal years get no verdict', () => {
  assert.equal(verdict('Acme revenue is $400B', { price: 250 }), null)
  assert.equal(verdict('Acme operating margin is 30%'), null)
  const january = { years: [{ end: '2026-01-25', revenue: 200e9 }] }
  assert.equal(verdict('Acme revenue was $200 billion in 2026', january), null)
  assert.equal(verdict('Acme revenue was $200 billion in fiscal 2026', january), true)
  const boom = {
    years: [
      { end: '2024-12-31', revenue: 10e9 },
      { end: '2025-12-31', revenue: 21e9 },
    ],
  }
  assert.equal(verdict('Acme revenue more than doubled', boom), true)
  assert.equal(verdict('Acme revenue tripled', boom), false)
  const loss = {
    years: [
      { end: '2024-12-31', revenue: 10e9, netIncome: -1e9 },
      { end: '2025-12-31', revenue: 10e9, netIncome: 1e9 },
    ],
  }
  assert.equal(verdict('Acme net income grew 200%', loss), null)
})
