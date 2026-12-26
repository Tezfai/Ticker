/**
 * Quant Lab commands. Everything is saved in the Git-ignored private-data/trading-agent folder.
 *
 *   npm run quant -- sync [--funding <folder>]
 *       Download practice-period history. The folder holds Kraken's extracted funding export and
 *       is needed the first time.
 *   npm run quant -- run
 *       Register every trial, score the practice period and save a report for the app.
 *   npm run quant -- note "<text>"
 *       Add a correction or a disclosure to the ledger. Nothing is ever edited or removed.
 *
 * For an independent reviewer, who must not be the person or model that wrote the rules:
 *
 *   npm run quant -- sync --sealed --dir <own folder> --funding <folder>
 *   npm run quant -- exam --dir <own folder> --reviewer "<name>"
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { collect } from '../apps/api/src/quant/collect.js'
import { createKraken } from '../apps/api/src/quant/kraken.js'
import { plan } from '../apps/api/src/quant/plan.js'
import { runExam, runResearch } from '../apps/api/src/quant/report.js'
import { createLedger, dataFiles, loadHistory, quantFolder } from '../apps/api/src/quant/store.js'

const percent = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      funding: { type: 'string' },
      dir: { type: 'string' },
      reviewer: { type: 'string' },
      sealed: { type: 'boolean' },
    },
  })
  const [command, text] = positionals
  const started = Date.now()
  const say = (line: string) =>
    console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)}s  ${line}`)
  const ledger = createLedger(quantFolder)
  const own = values.dir ? resolve(values.dir) : null
  // The manifest is saved last, so it is also missing after a download that was cut short.
  const history = (folder: string, to?: number) => {
    if (!existsSync(dataFiles(folder).manifest))
      throw new Error(`No finished download in ${folder}. Run sync first.`)
    return loadHistory(folder, to)
  }
  const reviewerFolder = () => {
    if (!own || own === resolve(quantFolder))
      throw new Error('Give the reviewer a separate folder with --dir.')
    return own
  }

  if (command === 'sync') {
    const folder = values.sealed ? reviewerFolder() : quantFolder
    const to = values.sealed ? plan.to : plan.exam
    await collect({ folder, kraken: createKraken(), to, archive: values.funding, say })
    say(
      values.sealed ? `Saved for the reviewer in ${folder}` : 'Saved. The last fifth stays sealed.',
    )
  } else if (command === 'run') {
    const report = runResearch({
      folder: quantFolder,
      history: history(quantFolder),
      ledger,
      say,
    })
    for (const s of report.strategies)
      say(
        `${s.trial} ${s.name}: ${s.verdict}. ${percent(s.result.netPct)} net, ${s.result.trades} trades, score ${s.result.tStat.toFixed(2)} against ${report.bar.toFixed(2)}`,
      )
    for (const p of report.study.parts)
      say(
        `${report.study.trial} ${p.split}: ${p.high.count} high, ${p.other.count} other, ${p.outcome}`,
      )
    say(`Saved run ${report.run}${report.repeats ? `, identical to ${report.repeats}` : ''}`)
  } else if (command === 'note') {
    if (!text?.trim()) throw new Error('Write the note in quotes.')
    ledger.append({ event: 'note', text: text.trim() })
    say('Added to the ledger.')
  } else if (command === 'exam') {
    const exam = runExam({
      folder: quantFolder,
      history: history(reviewerFolder(), plan.to),
      ledger,
      reviewer: values.reviewer ?? '',
    })
    for (const s of exam.strategies) say(`${s.id}: ${s.verdict}. ${s.reason}`)
    say(`Study: ${exam.study.outcome}. The sealed period is now used.`)
  } else throw new Error('Choose sync, run, note or exam. See the top of scripts/quant.ts.')
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
