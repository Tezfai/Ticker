import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  type AnnualStatement,
  buildPresetParams,
  computeCagrPct,
  computeMetrics,
  extractDcfAnchor,
  formatCompactUsd,
  formatMultiple,
  formatPercent,
  missingFigures,
  noValueReason,
  runDcfScenario,
  statementFcf,
} from '../src/valuation'

const mkYear = (year: number, metrics: AnnualStatement['metrics']): AnnualStatement => ({
  end: `${year}-09-30`,
  filed: `${year}-11-01`,
  form: '10-K',
  url: `https://www.sec.gov/Archives/edgar/data/320193/0000320193${String(year).slice(-2)}000100/0000320193-${String(year).slice(-2)}-000100-index.htm`,
  metrics,
})

test('a statement names the figures it lacks', () => {
  const full = {
    revenue: 100,
    grossProfit: 40,
    operatingIncome: 20,
    netIncome: 10,
    operatingCashFlow: 15,
    capex: 5,
    liabilities: 50,
    dilutedShares: 10,
  }
  assert.equal(missingFigures(mkYear(2025, full)), null)
  const { capex: _capex, ...noCapex } = full
  assert.match(missingFigures(mkYear(2025, noCapex)) ?? '', /no free cash flow in/)
  const { grossProfit: _gross, ...bank } = noCapex
  assert.match(missingFigures(mkYear(2025, bank)) ?? '', /no gross profit or free cash flow in/)
})

test('compact USD, multiples and percent formatters are deterministic', () => {
  assert.equal(formatCompactUsd(391_035_000_000), '$391.0B')
  assert.equal(formatCompactUsd(93_736_000_000), '$93.74B')
  assert.equal(formatCompactUsd(1_250_000_000_000), '$1.25T')
  assert.equal(formatCompactUsd(-42_500_000), '−$42.50M')
  assert.equal(formatMultiple(24.56), '24.6×')
  assert.equal(formatMultiple(null), '—')
  assert.equal(formatPercent(12.34, true), '+12.3%')
  assert.equal(formatPercent(-4.56, true), '−4.6%')
  assert.equal(formatPercent(null), '—')
})

test('computeMetrics derives margins, FCF, CAGR and live implied multiples without guessing missing fields', () => {
  const history: AnnualStatement[] = [
    mkYear(2024, { revenue: 100_000_000, netIncome: 20_000_000 }),
    mkYear(2025, { revenue: 110_000_000, netIncome: 25_000_000 }),
    mkYear(2026, {
      revenue: 121_000_000,
      grossProfit: 60_500_000,
      operatingIncome: 36_300_000,
      netIncome: 30_250_000,
      operatingCashFlow: 40_000_000,
      capex: 10_000_000,
      cash: 50_000_000,
      assets: 200_000_000,
      liabilities: 80_000_000,
      dilutedShares: 10_000_000,
    }),
  ]
  const m = computeMetrics(history, 60.5)
  assert.ok(m)
  assert.equal(m.fiscalYear, '2026')
  assert.equal(m.fcf, 30_000_000)
  assert.equal(m.grossMarginPct, 50)
  assert.equal(m.operatingMarginPct, 30)
  assert.equal(m.netMarginPct, 25)
  assert.ok(Math.abs((m.revenueYoYPct ?? 0) - 10) < 1e-9)
  assert.ok(Math.abs((m.netIncomeYoYPct ?? 0) - 21) < 1e-9)
  assert.equal(m.cagrYears, 2)
  assert.ok(Math.abs((m.revenueCagrPct ?? 0) - 10) < 1e-9)
  assert.equal(m.liabilityToAssetsPct, 40)
  assert.equal(m.marketCap, 605_000_000)
  assert.equal(m.pe, 20)
  assert.equal(m.ps, 5)
  assert.ok(Math.abs((m.pfcf ?? 0) - 605 / 30) < 1e-9)
  assert.ok(Math.abs((m.fcfYieldPct ?? 0) - (30 / 605) * 100) < 1e-9)

  // Missing price omits market-cap multiples; negative capex omits ambiguous FCF.
  const noPrice = computeMetrics(history, null)
  assert.equal(noPrice?.marketCap, null)
  assert.equal(noPrice?.pe, null)
  assert.equal(statementFcf(mkYear(2026, { operatingCashFlow: 100, capex: -10 })), null)
  assert.equal(computeCagrPct(0, 100, 3), null)
})

test('deterministic 5-year DCF math and Bear/Base/Bull presets behave monotonically', () => {
  const latest = mkYear(2026, {
    operatingCashFlow: 120_000_000,
    capex: 20_000_000,
    cash: 50_000_000,
    dilutedShares: 10_000_000,
  })
  const anchor = extractDcfAnchor(latest)
  assert.deepEqual(anchor, {
    baseCashFlow: 100_000_000,
    cash: 50_000_000,
    dilutedShares: 10_000_000,
  })

  // Exact hand-checked case: 0% growth, 10% discount, 10x terminal, $0 cash, 10M shares.
  // PV(5 yrs of $100M @ 10%) = 100M * 3.7907867694 = 379.078677M
  // PV(Terminal $1000M @ 10% yr 5) = 1000M / 1.1^5 = 620.921323M
  // Total = 1,000,000,000 exactly -> $100.00/share!
  const exact = runDcfScenario(
    {
      baseCashFlow: 100_000_000,
      cash: 0,
      dilutedShares: 10_000_000,
      growthRatePct: 0,
      discountRatePct: 10,
      terminalMultiple: 10,
    },
    80,
  )
  assert.ok(exact)
  assert.ok(Math.abs(exact.impliedPerShare - 100) < 1e-6)
  assert.ok(Math.abs((exact.diffVsPricePct ?? 0) - 25) < 1e-6)

  const bear = runDcfScenario({ ...anchor, ...buildPresetParams('bear', 12) }, 200)
  const base = runDcfScenario({ ...anchor, ...buildPresetParams('base', 12) }, 200)
  const bull = runDcfScenario({ ...anchor, ...buildPresetParams('bull', 12) }, 200)
  assert.ok(bear && base && bull)
  assert.ok(bear.impliedPerShare < base.impliedPerShare)
  assert.ok(base.impliedPerShare < bull.impliedPerShare)

  // Invalid inputs fail closed (null).
  assert.equal(
    runDcfScenario({ ...anchor, growthRatePct: 10, discountRatePct: 0, terminalMultiple: 15 }, 100),
    null,
  )
})

test('a value needs free cash flow that is known and above zero', () => {
  const full = { operatingCashFlow: 100, capex: 40, dilutedShares: 10 }
  assert.equal(extractDcfAnchor(mkYear(2025, full))?.baseCashFlow, 60)
  assert.equal(noValueReason(mkYear(2025, full)), null)

  // Cash from operations never stands in, whether spending is unknown or larger than it.
  const cases: [AnnualStatement['metrics'], RegExp][] = [
    [{ operatingCashFlow: 100, dilutedShares: 10 }, /no usable figure/],
    [{ ...full, capex: 130 }, /had none \(−\$30\)/],
    [{ ...full, capex: 100 }, /had none \(\$0\)/],
    [{ operatingCashFlow: 100, capex: 40 }, /no usable share count/],
  ]
  for (const [metrics, reason] of cases) {
    const statement = mkYear(2025, metrics)
    assert.equal(extractDcfAnchor(statement), null)
    assert.match(noValueReason(statement) ?? '', reason)
  }
})
