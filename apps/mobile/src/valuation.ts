export type FinancialMetricKey =
  | 'assets'
  | 'liabilities'
  | 'netIncome'
  | 'revenue'
  | 'operatingCashFlow'
  | 'grossProfit'
  | 'operatingIncome'
  | 'capex'
  | 'cash'
  | 'equity'
  | 'dilutedShares'

export type AnnualStatement = {
  end: string
  filed: string
  form: '10-K' | '10-K/A'
  url: string
  metrics: Partial<Record<FinancialMetricKey, number>>
}

export type ComputedMetrics = {
  fiscalYear: string
  fcf: number | null
  grossMarginPct: number | null
  operatingMarginPct: number | null
  netMarginPct: number | null
  fcfMarginPct: number | null
  revenueYoYPct: number | null
  netIncomeYoYPct: number | null
  revenueCagrPct: number | null
  cagrYears: number
  liabilityToAssetsPct: number | null
  marketCap: number | null
  pe: number | null
  ps: number | null
  pfcf: number | null
  fcfYieldPct: number | null
}

export type DcfInputs = {
  baseCashFlow: number
  cash: number
  dilutedShares: number
  growthRatePct: number
  discountRatePct: number
  terminalMultiple: number
}

export type DcfScenarioResult = {
  projectedCashFlows: number[]
  pvCashFlows: number
  terminalValue: number
  pvTerminalValue: number
  impliedEquityValue: number
  impliedPerShare: number
  diffVsPricePct: number | null
}

export type ScenarioPreset = 'bear' | 'base' | 'bull'

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

export function formatCompactUsd(value: number): string {
  const sign = value < 0 ? '−' : ''
  const abs = Math.abs(value)
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(abs >= 100e9 ? 1 : 2)}B`
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(abs >= 100e6 ? 1 : 2)}M`
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`
  return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
}

export function formatMultiple(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${value.toFixed(1)}×`
}

export function formatPercent(value: number | null, signed = false): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const sign = signed && value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(1)}%`
}

/**
 * Deterministic Free Cash Flow: Operating Cash Flow minus positive CapEx.
 * Omits when CapEx is missing or ambiguously signed.
 */
export function statementFcf(statement: AnnualStatement): number | null {
  const ocf = statement.metrics.operatingCashFlow
  const capex = statement.metrics.capex
  if (!finite(ocf) || !finite(capex) || capex < 0) return null
  return ocf - capex
}

/** Names the main figures that a statement lacks, so that a gap doesn't look like a fault. */
export function missingFigures(statement: AnnualStatement): string | null {
  const m = statement.metrics
  const missing = [
    finite(m.revenue) ? '' : 'revenue',
    finite(m.grossProfit) ? '' : 'gross profit',
    finite(m.operatingIncome) ? '' : 'operating income',
    finite(m.netIncome) ? '' : 'net income',
    statementFcf(statement) === null ? 'free cash flow' : '',
    finite(m.liabilities) ? '' : 'total liabilities',
    positive(m.dilutedShares) ? '' : 'share count',
  ].filter(Boolean)
  if (!missing.length) return null
  const last = missing.pop()
  const list = missing.length ? `${missing.join(', ')} or ${last}` : last
  return `Ticker found no ${list} in this filing’s SEC data, so anything that needs it is left out.`
}

export function fiscalYearLabel(isoDate: string): string {
  return isoDate.slice(0, 4)
}

export function computeCagrPct(start: number, end: number, years: number): number | null {
  if (!positive(start) || !positive(end) || years < 1) return null
  return ((end / start) ** (1 / years) - 1) * 100
}

export function computeMetrics(
  history: AnnualStatement[],
  currentPrice: number | null,
): ComputedMetrics | null {
  if (!history.length) return null
  const ordered = [...history].sort((a, b) => a.end.localeCompare(b.end))
  const latest = ordered[ordered.length - 1]
  const prior = ordered.length >= 2 ? ordered[ordered.length - 2] : null
  const m = latest.metrics
  const fcf = statementFcf(latest)
  const rev = m.revenue

  const margin = (num: number | null | undefined) =>
    finite(num) && positive(rev) ? (num / rev) * 100 : null

  const yoy = (curr: number | undefined, prev: number | undefined) =>
    finite(curr) && positive(prev) ? ((curr - prev) / prev) * 100 : null

  const revSeries = ordered.map((p) => p.metrics.revenue).filter((v): v is number => positive(v))
  const cagrYears = revSeries.length >= 3 ? revSeries.length - 1 : 0
  const revenueCagrPct =
    cagrYears >= 2 ? computeCagrPct(revSeries[0], revSeries[revSeries.length - 1], cagrYears) : null

  const shares = m.dilutedShares
  const marketCap = positive(currentPrice) && positive(shares) ? currentPrice * shares : null
  const pe = marketCap !== null && positive(m.netIncome) ? marketCap / m.netIncome : null
  const ps = marketCap !== null && positive(rev) ? marketCap / rev : null
  const pfcf = marketCap !== null && positive(fcf) ? marketCap / fcf : null
  const fcfYieldPct = marketCap !== null && positive(fcf) ? (fcf / marketCap) * 100 : null
  const liabilityToAssetsPct =
    finite(m.liabilities) && positive(m.assets) ? (m.liabilities / m.assets) * 100 : null

  return {
    fiscalYear: fiscalYearLabel(latest.end),
    fcf,
    grossMarginPct: margin(m.grossProfit),
    operatingMarginPct: margin(m.operatingIncome),
    netMarginPct: margin(m.netIncome),
    fcfMarginPct: margin(fcf),
    revenueYoYPct: yoy(rev, prior?.metrics.revenue),
    netIncomeYoYPct: yoy(m.netIncome, prior?.metrics.netIncome),
    revenueCagrPct,
    cagrYears,
    liabilityToAssetsPct,
    marketCap,
    pe,
    ps,
    pfcf,
    fcfYieldPct,
  }
}

export function buildPresetParams(
  preset: ScenarioPreset,
  historicalCagrPct: number | null,
): { growthRatePct: number; discountRatePct: number; terminalMultiple: number } {
  // Clamp historical growth into a sober base range (3% to 18%) so outliers never blow up the model.
  const baseGrowth =
    historicalCagrPct !== null && Number.isFinite(historicalCagrPct)
      ? Math.round(Math.max(3, Math.min(18, historicalCagrPct)))
      : 8
  if (preset === 'bear') {
    return {
      growthRatePct: Math.max(-5, baseGrowth - 4),
      discountRatePct: 11.5,
      terminalMultiple: 12,
    }
  }
  if (preset === 'bull') {
    return {
      growthRatePct: Math.min(28, baseGrowth + 4),
      discountRatePct: 8.5,
      terminalMultiple: 22,
    }
  }
  return {
    growthRatePct: baseGrowth,
    discountRatePct: 10,
    terminalMultiple: 16,
  }
}

/**
 * Deterministic 5-year Discounted Cash Flow scenario model.
 * Projects annual cash flow at growthRatePct for 5 years, discounts each year
 * and a terminal exit multiple at discountRatePct, adds audited cash, and divides
 * by audited diluted share count. Illustrative scenario only — not a price target.
 */
export function runDcfScenario(
  inputs: DcfInputs,
  currentPrice: number | null,
): DcfScenarioResult | null {
  if (
    !positive(inputs.baseCashFlow) ||
    !positive(inputs.dilutedShares) ||
    !finite(inputs.cash) ||
    inputs.cash < 0 ||
    !finite(inputs.growthRatePct) ||
    inputs.growthRatePct < -50 ||
    inputs.growthRatePct > 60 ||
    !positive(inputs.discountRatePct) ||
    inputs.discountRatePct > 40 ||
    !positive(inputs.terminalMultiple) ||
    inputs.terminalMultiple > 60
  )
    return null

  const g = inputs.growthRatePct / 100
  const r = inputs.discountRatePct / 100
  const projectedCashFlows: number[] = []
  let pvCashFlows = 0
  let cf = inputs.baseCashFlow
  for (let year = 1; year <= 5; year++) {
    cf = cf * (1 + g)
    projectedCashFlows.push(cf)
    pvCashFlows += cf / (1 + r) ** year
  }
  const terminalValue = projectedCashFlows[4] * inputs.terminalMultiple
  const pvTerminalValue = terminalValue / (1 + r) ** 5
  const impliedEquityValue = pvCashFlows + pvTerminalValue + inputs.cash
  const impliedPerShare = impliedEquityValue / inputs.dilutedShares
  const diffVsPricePct = positive(currentPrice)
    ? ((impliedPerShare - currentPrice) / currentPrice) * 100
    : null

  return {
    projectedCashFlows,
    pvCashFlows,
    terminalValue,
    pvTerminalValue,
    impliedEquityValue,
    impliedPerShare,
    diffVsPricePct,
  }
}

/** Free cash flow only. Cash from operations ignores spending on equipment, so a value would look too high. */
export function extractDcfAnchor(
  statement: AnnualStatement,
): Pick<DcfInputs, 'baseCashFlow' | 'cash' | 'dilutedShares'> | null {
  const { cash, dilutedShares } = statement.metrics
  const fcf = statementFcf(statement)
  if (!positive(dilutedShares) || !positive(fcf)) return null
  return { baseCashFlow: fcf, cash: finite(cash) && cash >= 0 ? cash : 0, dilutedShares }
}

/** Says why a company gets no value, so that a missing section doesn't look like a fault. */
export function noValueReason(statement: AnnualStatement): string | null {
  const fcf = statementFcf(statement)
  if (fcf === null)
    return 'This model starts from free cash flow: the cash left after running the business and paying for buildings and equipment. Ticker found no usable figure for that in this filing, and a value without it would be a guess.'
  if (fcf <= 0)
    return `This model needs cash left over at the end of the year. After paying for buildings and equipment, this company had none (${formatCompactUsd(fcf)}), so the arithmetic doesn’t work here. That can also happen while a company is investing heavily.`
  if (!positive(statement.metrics.dilutedShares))
    return 'This model ends by dividing the value by the number of shares. Ticker found no usable share count in this filing, so there is no value per share.'
  return null
}
