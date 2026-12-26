import { emptySeries, mid, type Series } from './history.js'
import { judge } from './judge.js'
import { costs, plan, universe } from './plan.js'
import { basketReturns, performance, remember, replay } from './replay.js'
import { leaks, type Rule, rules } from './rules.js'
import { random } from './stats.js'

// Tests of the test. All of these prices are invented and never mix with market results.

/**
 * Invented markets with no edge to find: price moves are random and exactly offset any funding.
 * `planted` adds a known rebound, spread over the four hours after each sharp drop.
 */
export function inventedMarkets(seed: number, days: number, planted = 0): Series[] {
  const next = random(seed)
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
  const usual = 0.008
  return universe.map(({ symbol }) => {
    const length = days * 24 + 1
    const s = emptySeries(symbol, plan.from, length)
    let price = 100
    let rate = 0
    let rebound = 0
    const quote = (value: number) => [value * 0.9998, value * 1.0002]
    for (let i = 0; i < length; i++) {
      ;[s.bid[i], s.ask[i]] = quote(price)
      rate = 0.97 * rate + 3e-6 * normal()
      s.rate[i] = rate
      s.funding[i] = rate * price
      const shocked = next() < 0.01
      const shock = shocked ? (next() < 0.5 ? -1 : 1) * (0.04 + 0.01 * next()) : 0
      // The first ten minutes pass before an order can fill, so a planted edge starts after them.
      const early = usual * Math.sqrt(1 / 6) * normal()
      const late = usual * Math.sqrt(5 / 6) * normal() + shock
      const fill = price * Math.exp(early)
      s.fillAt[i] = s.start + i * 3600 + 600
      ;[s.fillBid[i], s.fillAsk[i]] = quote(fill)
      s.buy[i] = s.fillAsk[i] * 1.0001
      s.sell[i] = s.fillBid[i] * 0.9999
      const lift = rebound > 0 ? planted / 4 : 0
      rebound = shock < 0 ? 4 : Math.max(0, rebound - 1)
      const fair = -(usual * usual) / 2 - 0.01 * (Math.cosh(0.045) - 1) + rate
      price *= Math.exp(early + late + fair + lift)
    }
    return s
  })
}

/** Buys whenever the next hour will be higher. It must be caught. */
export const cheater: Pick<Rule, 'enter' | 'exit'> = {
  enter: (s, i) => mid(s, i + 1) > mid(s, i),
  exit: () => null,
}

export function sampleChecks(length: number, count: number, seed = 7) {
  const next = random(seed)
  const first = 400
  return Array.from({ length: count }, () => first + Math.floor(next() * (length - first - 2)))
}

export type Controls = ReturnType<typeof runControls>

export function runControls(markets = 12, days = 400) {
  const to = plan.from + days * 86400
  const honest = { problems: [], mismatchPct: 0, leaks: 0, checks: 1 }
  let runs = 0
  let passed = 0
  for (let m = 0; m < markets; m++) {
    const all = inventedMarkets(1000 + m, days)
    const basket = basketReturns(all, plan.from, to)
    for (const rule of rules) {
      const result = performance(replay(remember(rule), all, plan.from, to, costs), basket)
      runs++
      if (judge(result, 1, honest).verdict === 'blocked') passed++
    }
  }
  const plantedBp = 200
  const planted = inventedMarkets(77, days, plantedBp / 10000)
  const rebound = rules.find((r) => r.id === 'rebound') ?? rules[0]
  const found = performance(
    replay(remember(rebound), planted, plan.from, to, costs),
    basketReturns(planted, plan.from, to),
  )
  const market = inventedMarkets(5, 60)[0]
  const checks = sampleChecks(market.bid.length, 200)
  return {
    noise: { runs, passed },
    planted: {
      plantedBp,
      /** Every round trip pays at least 20 bp, so a perfect harness reads this much lower. */
      expectedBp: plantedBp - 20,
      measuredBp: found.averageNetBp ?? 0,
      trades: found.trades,
      found: judge(found, 1, honest).verdict === 'blocked',
    },
    cheater: { checks: checks.length, caught: leaks(cheater, market, checks) },
  }
}
