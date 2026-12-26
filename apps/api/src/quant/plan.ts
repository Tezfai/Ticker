// Everything here was fixed before any rule was scored. Changing a value that affects
// eligibility, cost, risk or scoring creates a new trial in the ledger.
const day = 86400
const from = Date.parse('2023-06-01T00:00:00Z') / 1000

export const hour = 3600

/** Unix seconds. The whole window is split by elapsed time, 60/20/20, before looking for signals. */
export const plan = {
  /** Kraken's order book history begins here. The gap to `from` only warms up lookbacks. */
  firstQuote: from - day / 2,
  from,
  validation: from + 780 * day,
  exam: from + 1040 * day,
  to: from + 1300 * day,
}

export type Contract = { symbol: string; coin: string; name: string; lot: number }

/**
 * The ten most traded Kraken perpetuals in May 2023, the month before the test begins.
 * Two were later delisted. Dropping them would flatter the results, so they stay in.
 * `lot` is the number of decimals in the smallest order.
 */
export const universe: Contract[] = [
  { symbol: 'PF_XBTUSD', coin: 'BTC', name: 'Bitcoin', lot: 4 },
  { symbol: 'PF_ETHUSD', coin: 'ETH', name: 'Ethereum', lot: 3 },
  { symbol: 'PF_LTCUSD', coin: 'LTC', name: 'Litecoin', lot: 2 },
  { symbol: 'PF_SOLUSD', coin: 'SOL', name: 'Solana', lot: 2 },
  { symbol: 'PF_XRPUSD', coin: 'XRP', name: 'XRP', lot: 0 },
  { symbol: 'PF_MATICUSD', coin: 'MATIC', name: 'Polygon', lot: 0 },
  { symbol: 'PF_CRVUSD', coin: 'CRV', name: 'Curve', lot: 0 },
  { symbol: 'PF_FTMUSD', coin: 'FTM', name: 'Fantom', lot: 0 },
  { symbol: 'PF_ADAUSD', coin: 'ADA', name: 'Cardano', lot: 0 },
  { symbol: 'PF_LINKUSD', coin: 'LINK', name: 'Chainlink', lot: 1 },
]

export const contractFor = (symbol: string) => universe.find((c) => c.symbol === symbol)

export const costs = {
  /** Kraken's published base taker fee, per side. */
  taker: 0.0005,
  /** Fee, spread and slippage together never count for less than this per side. */
  floor: 0.001,
}
export type Costs = { taker: number; floor: number; multiple?: number }

export const limits = {
  /** Percent of equity a trade may plan to lose, before drawdown reductions. */
  lossPct: 0.5,
  namePct: 10,
  names: 5,
  /** From each drawdown percentage, the share of the loss budget still allowed. */
  ladder: [
    [5, 0.5],
    [10, 0.25],
    [15, 0],
  ] as const,
  dailyLossPct: 2,
  spreadBp: 30,
  /** The quote history prices a $1,000 order, so no order may be larger. */
  orderUsd: 1000,
  /** An entry is cancelled when the price has run this far past the decision. */
  chasePct: 1,
  /** An order this many times the approved normal size is treated as a fault. */
  sizeMultiple: 3,
  silenceHours: 2,
}
export type Limits = typeof limits

export const scoring = {
  equity: 10000,
  minimumTrades: 100,
  /** Newey-West lag in days for the evidence score. */
  lagDays: 10,
  /** Two calculations of the same result may differ only by rounding. */
  mismatchPct: 0.01,
}
