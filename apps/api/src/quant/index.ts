import type { LlmConfig } from '../llm.js'
import { createCoach, createDesk } from './agents.js'
import { createFlex } from './appraise.js'
import { createAssistant } from './assistant.js'
import { createBot } from './bot.js'
import type { Strategy } from './flex.js'
import { createFollow } from './follow.js'
import { createKraken, type Kraken } from './kraken.js'
import { costs, limits, scoring } from './plan.js'
import { codePrint, examFor, latestReport } from './report.js'
import { createLedger, quantFolder } from './store.js'

export type QuantService = ReturnType<typeof createQuant>

/** The rules every test and paper run follows, so the app never repeats a number by hand. */
const terms = {
  equity: scoring.equity,
  orderUsd: limits.orderUsd,
  coins: limits.names,
  lossPct: limits.lossPct,
  dailyLossPct: limits.dailyLossPct,
  haltPct: limits.ladder[limits.ladder.length - 1][0],
  silenceHours: limits.silenceHours,
  feePct: costs.taker * 100,
  floorPct: costs.floor * 100,
}

/** The research results, the paper bot and the flex bot, as the app sees them. */
export function createQuant(
  options: {
    folder?: string
    kraken?: Kraken
    clock?: () => number
    say?: (line: string) => void
    /** Keys for the AI that drafts and argues. Without one, everything else still works. */
    ai?: LlmConfig
    dailyCalls?: number
    fetcher?: typeof fetch
  } = {},
) {
  const { folder = quantFolder, kraken = createKraken(), clock, say } = options
  const { ai, dailyCalls, fetcher } = options
  const ledger = createLedger(folder)
  const flex = createFlex(folder, say)
  const assistant = createAssistant({ folder, ai, dailyCalls, fetcher, clock, say })
  const desk = createDesk({ folder, flex, assistant, labTrials: () => ledger.trials(), clock, say })
  /** A test counts every idea behind it, so one the agents found among many has a higher bar. */
  const test = (x: Strategy, ideas: number) => flex.test(x, ideas + desk.extra(x))
  const follow = createFollow({ folder, test, kraken, clock, say })
  return {
    bot: createBot({ folder, kraken, clock, say }),
    flex: { info: flex.info, test },
    assistant,
    desk,
    follow,
    coach: createCoach({ folder, assistant, follow, clock }),
    research() {
      const report = latestReport(folder)
      if (!report) return { report: null }
      const exam = examFor(folder, report.run)
      const entries = ledger.read()
      return {
        terms,
        report: {
          ...report,
          strategies: report.strategies.map((s) => {
            const final = exam?.strategies.find((x) => x.id === s.id)
            return final
              ? { ...s, verdict: final.verdict, reason: final.reason, exam: final.result }
              : { ...s, exam: null }
          }),
        },
        /** False when the rules changed after this run, so it no longer describes them. */
        current: report.prints.code === codePrint(),
        exam: exam && { reviewer: exam.reviewer, openedAt: exam.openedAt, study: exam.study },
        ledger: entries
          .filter((e) => e.event === 'registered')
          .map((e) => {
            const scores = entries.filter((x) => x.event === 'scored' && x.trial === e.trial)
            const last = scores.at(-1)
            return {
              trial: String(e.trial),
              id: String(e.id),
              version: Number(e.version),
              at: e.at,
              runs: new Set(scores.map((x) => x.run)).size,
              result: last ? String(last.verdict ?? last.outcome) : null,
            }
          }),
        notes: entries.flatMap((e) =>
          e.event === 'note' ? [{ at: e.at, text: String(e.text) }] : [],
        ),
      }
    },
  }
}
