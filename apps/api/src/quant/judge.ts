import { limits, scoring } from './plan.js'
import type { Performance } from './replay.js'
import { signed } from './rules.js'
import { luckBar } from './stats.js'

export type Integrity = {
  /** Clock and price problems found by the second calculation. */
  problems: string[]
  mismatchPct: number
  /** Decisions that changed when later data was hidden, out of `checks`. */
  leaks: number
  checks: number
}
export type Gate = { label: string; need: string; got: string; passed: boolean }
export type Verdict = 'rejected' | 'blocked' | 'accepted'

/**
 * Apply every acceptance rule to the practice period. A single failure rejects the rule. Passing
 * them all still leaves it blocked, because only an independent reviewer may run the sealed period.
 */
export function judge(p: Performance, trials: number, integrity: Integrity) {
  const bar = luckBar(trials)
  const score = p.tStat
  const sound =
    integrity.leaks === 0 &&
    integrity.checks > 0 &&
    !integrity.problems.length &&
    integrity.mismatchPct < scoring.mismatchPct
  const gates: Gate[] = [
    {
      label: 'The numbers can be trusted',
      need: 'No use of future data, and a second calculation agrees',
      got: sound
        ? `No errors in ${integrity.checks} checks`
        : (integrity.problems[0] ??
          (integrity.leaks
            ? `${integrity.leaks} decisions used future data`
            : `Results differ by ${integrity.mismatchPct.toFixed(2)}%`)),
      passed: sound,
    },
    {
      label: 'Enough trades to judge',
      need: `At least ${scoring.minimumTrades}`,
      got: String(p.trades),
      passed: p.trades >= scoring.minimumTrades,
    },
    {
      label: 'Stayed within the risk limits',
      need: `Never down ${limits.ladder[limits.ladder.length - 1][0]}% from a high`,
      got: `Worst fall ${p.maxDrawdownPct.toFixed(1)}%`,
      passed: p.haltedAt === null,
    },
    {
      label: 'Made money after costs',
      need: 'Above 0%',
      got: signed(p.netPct),
      passed: p.netPct > 0,
    },
    {
      label: 'Beat holding the same coins',
      need: 'A higher average daily return',
      got: `${signed(p.excessAnnualPct)} a year`,
      passed: p.excessAnnualPct > 0,
    },
    {
      label: 'Unlikely to be luck',
      need: `Evidence score above ${bar.toFixed(2)}`,
      got: Number.isFinite(score) ? score.toFixed(2).replace('-', '−') : 'Not measurable',
      passed: score > bar,
    },
  ]
  const failed = gates.findIndex((g) => !g.passed)
  const span = `${p.days.toLocaleString('en-US')} days`
  const reasons = [
    `The result cannot be trusted: ${gates[0].got.toLowerCase()}.`,
    `It completed only ${p.trades} trades, and ${scoring.minimumTrades} are needed to judge it.`,
    `It fell ${p.maxDrawdownPct.toFixed(1)}% from a high and was stopped by the risk limits.`,
    `It lost ${Math.abs(p.netPct).toFixed(1)}% after costs over ${span}.`,
    `It made ${p.netPct.toFixed(1)}% after costs over ${span}, but holding the same coins did better.`,
    `It made ${p.netPct.toFixed(1)}% after costs, but its evidence score of ${gates[5].got} is short of the ${bar.toFixed(2)} needed to treat that as more than luck.`,
  ]
  return {
    verdict: (failed < 0 ? 'blocked' : 'rejected') as Verdict,
    reason:
      failed < 0
        ? 'It passed every practice check. An independent reviewer must run the sealed period next.'
        : reasons[failed],
    gates,
    bar,
  }
}
