import * as WebBrowser from 'expo-web-browser'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import Share2 from 'lucide-react-native/icons/share-2'
import { useMemo } from 'react'
import { ActivityIndicator, Share, Text, View } from 'react-native'
import { when } from './crypto'
import { usePreview } from './crypto-ui'
import { AgentsCard, FlexCard, type FlexPage, FlexScreen, useFlex } from './flex-ui'
import { LineKey, PairChart, PairSpark } from './pair-chart'
import { PaperPage, statusNames, usePaper } from './paper-ui'
import {
  count,
  doubts,
  exact,
  headline,
  holdTime,
  localTime,
  monthYear,
  outcomes,
  pairOf,
  parseResearch,
  partName,
  pct,
  type Research,
  runOf,
  type Strategy,
  strongest,
  studyOutcome,
  studyReason,
  usd,
  utcDay,
  utcTime,
  verdicts,
} from './quant'
import {
  Bars,
  Card,
  Checks,
  Facts,
  Fold,
  Mark,
  Money,
  RangeBar,
  Section,
  StyledText,
  Table,
  VerdictLabel,
} from './quant-parts'
import { Button, Heading, Link, Notice, Screen, s, useColors } from './ui'

export type LabPage =
  | { kind: 'strategy'; id: string }
  | { kind: 'study' }
  | { kind: 'method' }
  | { kind: 'paper'; rule?: string }
  | FlexPage
type Open = (page: LabPage) => void

const labPages = new Set<string>([
  'strategy',
  'study',
  'method',
  'paper',
  'flex',
  'flex-build',
  'flex-rule',
  'flex-result',
  'flex-guide',
  'flex-agents',
  'flex-idea',
  'flex-follow',
  'flex-compare',
] satisfies LabPage['kind'][])
export const isLabPage = (page?: { kind: string }): page is LabPage =>
  !!page && labPages.has(page.kind)
const isFlexPage = (page?: LabPage): page is FlexPage => !!page?.kind.startsWith('flex')

/** Loads only while a Quant Lab screen is showing, and keeps the last answer between screens. */
export function useLab(userId: string, attempt: number, enabled: boolean, page?: LabPage) {
  const flexing = isFlexPage(page)
  return {
    research: usePreview('quant', parseResearch, attempt, enabled && !flexing),
    paper: usePaper(attempt, enabled && !flexing),
    flex: useFlex(userId, attempt, flexing ? page : undefined),
  }
}
export type Lab = ReturnType<typeof useLab>

const studyName = 'Bitcoin funding study'
const names: [string, string] = ['After costs', 'Just holding']
const resultNames: Record<string, string> = {
  ...verdicts,
  insufficient: 'Too few events',
  unresolved: 'No clear difference',
  higher: 'Stronger',
  lower: 'Weaker',
}

function Figure({
  label,
  value,
  line,
}: {
  label: string
  value: string
  line?: 'first' | 'second'
}) {
  const c = useColors()
  return (
    <View style={{ gap: 2 }}>
      <View style={[s.row, { gap: 5 }]}>
        {line ? <LineKey width={14} second={line === 'second'} /> : null}
        <Text style={{ fontSize: 12.5, color: c.muted }}>{label}</Text>
      </View>
      <Text style={[s.label, { color: c.ink, fontSize: 17, fontVariant: ['tabular-nums'] }]}>
        {value}
      </Text>
    </View>
  )
}

const controlsText = ({ noise, planted, cheater }: Research['report']['controls']) =>
  [
    `${noise.passed} of ${noise.runs} tests on random prices passed`,
    planted.found ? 'a planted edge was found' : 'a planted edge was missed',
    `and a rule that peeks ahead ${cheater.caught ? 'was caught' : 'got through'}.`,
  ].join(', ')

/** The Quant Lab tab: what was learned, what is running, then the evidence. */
export function LabPanel({ lab, open }: { lab: Lab; open: Open }) {
  const c = useColors()
  const { data, note, loading } = lab.research
  if (data === undefined)
    return loading ? (
      <ActivityIndicator color={c.accent} />
    ) : (
      <View style={{ gap: 8 }}>
        <Notice message={note || 'Quant Lab couldn’t load.'} />
        <StyledText>
          It works while the Ticker API is running on your computer and your phone is on the same
          network.
        </StyledText>
      </View>
    )
  if (data === null)
    return (
      <>
        <Card>
          <StyledText as="headline">No test has been run yet.</StyledText>
          <StyledText>
            On the computer that runs Ticker, use “npm run quant -- sync” to download past prices,
            then “npm run quant -- run”. The first download also needs Kraken’s funding file. The
            README explains how to get it.
          </StyledText>
        </Card>
        <FlexCard flex={lab.flex} open={open} />
      </>
    )
  const { report, terms } = data
  const top = strongest(report.strategies)
  const said = studyOutcome(data.exam ? [data.exam.study] : report.study.parts)
  return (
    <>
      {note ? <Notice message={note} /> : null}
      {data.current ? null : (
        <Notice message="The rules changed after this test. Run “npm run quant -- run” on your computer to update it." />
      )}
      <Card>
        <StyledText>Last test · {when(report.createdAt)}</StyledText>
        <StyledText as="headline">{headline(report.strategies)}</StyledText>
        {top ? (
          <>
            <StyledText as="body">
              {top.verdict === 'rejected' ? `${top.name} came closest. ` : `${top.name}: `}
              {top.reason}
            </StyledText>
            {doubts(top) ? <StyledText>{doubts(top)}</StyledText> : null}
          </>
        ) : null}
      </Card>
      <Section
        title="Try it yourself"
        note="New here? Start with the flex bot. All three use real prices and pretend money."
      >
        <FlexCard flex={lab.flex} open={open} />
        <AgentsCard open={open} />
        <PaperCard lab={lab} open={open} />
        <Link
          label="How to test a strategy"
          onPress={() => open({ kind: 'flex-guide', from: 'lab' })}
        />
      </Section>
      <Section
        title="Strategies"
        note={`Tested on ${report.coverage.coins.length} coins, ${monthYear(report.from)} to ${monthYear(report.to)}`}
      >
        {report.strategies.map((x) => (
          <StrategyCard key={x.id} x={x} equity={terms.equity} open={open} />
        ))}
      </Section>
      <Section title="Open question">
        <Card onPress={() => open({ kind: 'study' })} hint="Opens the study">
          <View style={s.row}>
            <StyledText as="title">{studyName}</StyledText>
            <ChevronRight size={17} color={c.muted} />
          </View>
          <StyledText>{report.study.question}</StyledText>
          <Text style={[s.label, { color: c.ink }]}>{outcomes[said]}</Text>
        </Card>
      </Section>
      <Card onPress={() => open({ kind: 'method' })} hint="Opens the method and records">
        <View style={s.row}>
          <StyledText as="title">How these tests work</StyledText>
          <ChevronRight size={17} color={c.muted} />
        </View>
        <StyledText>{controlsText(report.controls)}</StyledText>
      </Card>
      <StyledText>
        Based on Kraken perpetual futures prices. Past results don’t predict future ones, and none
        of this is investment advice.
      </StyledText>
    </>
  )
}

function StrategyCard({ x, equity, open }: { x: Strategy; equity: number; open: Open }) {
  const pair = useMemo(() => pairOf(x.curve, equity), [x.curve, equity])
  return (
    <Card onPress={() => open({ kind: 'strategy', id: x.id })} hint="Opens the full test">
      <View style={s.row}>
        <StyledText as="title">{x.name}</StyledText>
        <VerdictLabel verdict={x.verdict} />
      </View>
      <StyledText>{x.summary}</StyledText>
      <PairSpark pair={pair} />
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <Figure line="first" label={names[0]} value={pct(x.result.netPct)} />
        <Figure line="second" label={names[1]} value={pct(x.result.comparatorPct)} />
        <Figure label="Trades" value={count(x.result.trades)} />
      </View>
    </Card>
  )
}

function PaperCard({ lab, open }: { lab: Lab; open: Open }) {
  const c = useColors()
  const { view, note } = lab.paper
  const run = runOf(view)
  const status = view ? statusNames[view.status] : note ? 'Unavailable' : 'Checking…'
  return (
    <Card onPress={() => open({ kind: 'paper' })} hint="Opens the paper bot">
      <View style={s.row}>
        <StyledText as="title">{run ? `Paper bot · ${run.name}` : 'Paper bot'}</StyledText>
        <Text style={[s.small, { color: c.muted }]}>{status}</Text>
        <ChevronRight size={17} color={c.muted} />
      </View>
      {run ? (
        <>
          <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <Figure label="Pretend money" value={usd(run.equity, { cents: true })} />
            <Figure label="This run" value={pct(run.netPct, 2)} />
            <Figure label={names[1]} value={pct(run.comparatorPct, 2)} />
          </View>
          {run.nextCheckAt ? (
            <StyledText>Next check {localTime(run.nextCheckAt)}</StyledText>
          ) : null}
        </>
      ) : (
        <StyledText>Watch a strategy trade live prices with pretend money.</StyledText>
      )}
    </Card>
  )
}

/** Every Quant Lab page that opens over the tabs. */
export function LabScreen({
  page,
  lab,
  back,
  open,
  refresh,
}: {
  page: LabPage
  lab: Lab
  back: () => void
  open: Open
  refresh: () => void
}) {
  const c = useColors()
  const { data, note, loading } = lab.research
  if (isFlexPage(page))
    return <FlexScreen page={page} flex={lab.flex} back={back} open={open} refresh={refresh} />
  if (page.kind === 'paper')
    return (
      <PaperPage
        research={data ?? null}
        paper={lab.paper}
        rule={page.rule}
        back={back}
        refresh={refresh}
        refreshing={loading}
      />
    )
  const strategy =
    page.kind === 'strategy' ? data?.report.strategies.find((x) => x.id === page.id) : undefined
  if (!data || (page.kind === 'strategy' && !strategy))
    return (
      <Screen back={back}>
        {loading ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Notice message={note || 'This test is no longer available.'} />
        )}
      </Screen>
    )
  if (page.kind === 'method') return <MethodPage data={data} back={back} />
  if (page.kind === 'study') return <StudyPage data={data} back={back} />
  return strategy ? (
    <StrategyPage
      key={strategy.id}
      x={strategy}
      data={data}
      active={!!runOf(lab.paper.view) && lab.paper.view?.status !== 'finished'}
      back={back}
      open={open}
    />
  ) : null
}

function StrategyPage({
  x,
  data,
  active,
  back,
  open,
}: {
  x: Strategy
  data: Research
  active: boolean
  back: () => void
  open: Open
}) {
  const { report, terms } = data
  const { result: r, trace } = x
  const pair = useMemo(() => pairOf(x.curve, terms.equity), [x.curve, terms.equity])
  const best = x.coins[0]
  const worst = x.coins.at(-1)
  const last = x.parts.at(-1)
  const doubled = x.stress.find((t) => t.label === 'Costs doubled')
  const total = (r.netPct / 100) * terms.equity
  const range = r.excessRangePct
  const settled = !range
    ? ''
    : range[0] > 0
      ? 'The whole likely range is above zero.'
      : range[1] < 0
        ? 'The whole likely range is below zero, so it probably does worse.'
        : 'The likely range includes zero, so the real difference could be nothing.'
  return (
    <Screen back={back}>
      <Heading title={x.name} note={x.summary} />
      <Card>
        <VerdictLabel verdict={x.verdict} />
        <StyledText as="body">{x.reason}</StyledText>
        {doubts(x) ? <StyledText>{doubts(x)}</StyledText> : null}
      </Card>
      <Card>
        <PairChart
          pair={pair}
          names={names}
          label={`${x.name} compared with just holding`}
          at={(i) => utcDay(x.curve[i][0])}
          rest={[monthYear(report.from), monthYear(report.to)]}
          format={(n) => pct(n)}
        />
        <StyledText>
          A pretend {usd(terms.equity)} account with {Math.round(r.exposurePct)}% invested on
          average. Just holding keeps the same coins and the same average amount all the time, and
          pays no costs.
        </StyledText>
      </Card>
      {x.exam ? (
        <Section title="Sealed period" note="Opened once, by an independent reviewer">
          <Facts
            items={[
              { label: names[0], value: pct(x.exam.netPct), tone: x.exam.netPct },
              { label: names[1], value: pct(x.exam.comparatorPct), tone: x.exam.comparatorPct },
              { label: 'Trades', value: count(x.exam.trades) },
              { label: 'Worst fall', value: pct(-x.exam.maxDrawdownPct) },
            ]}
          />
        </Section>
      ) : null}
      <Section title="Checks" note={`A strategy has to pass all ${x.gates.length}.`}>
        <Checks items={x.gates} />
      </Section>
      <Section title="Results" note={`${count(r.days)} days, after costs`}>
        <Facts
          items={[
            { label: 'Per year', value: pct(r.annualPct), tone: r.annualPct },
            { label: 'Worst fall', value: pct(-r.maxDrawdownPct), sub: 'from a high' },
            {
              label: 'Trades',
              value: count(r.trades),
              sub: `${Math.round((r.trades / r.days) * 30)} a month`,
            },
            {
              label: 'Winners',
              value: r.winPct === null ? '—' : `${Math.round(r.winPct)}%`,
              sub: 'of trades',
            },
            {
              label: 'Average trade',
              value: r.trades ? usd(r.dollars.net / r.trades, { signed: true, cents: true }) : '—',
              tone: r.dollars.net,
            },
            {
              label: 'Typical hold',
              value: r.medianHoldHours === null ? '—' : holdTime(r.medianHoldHours),
            },
            {
              label: 'Sharpe ratio',
              value: r.sharpe === null ? '—' : r.sharpe.toFixed(2).replace('-', '−'),
              sub: 'return for its ups and downs',
            },
            {
              label: 'Worst month',
              value: r.worstMonth ? pct(r.worstMonth.pct) : '—',
              sub: r.worstMonth
                ? monthYear(Date.parse(`${r.worstMonth.month}-01T00:00:00Z`) / 1000)
                : undefined,
            },
          ]}
        />
      </Section>
      <Section title="Skill or luck?">
        <Card>
          <StyledText as="body">
            {r.excessAnnualPct >= 0 ? 'Ahead of' : 'Behind'} just holding by{' '}
            {Math.abs(r.excessAnnualPct).toFixed(1)}% a year.
          </StyledText>
          {range ? (
            <RangeBar
              low={range[0]}
              value={r.excessAnnualPct}
              high={range[1]}
              format={(n) => pct(n)}
            />
          ) : null}
          <StyledText>
            {settled} Its evidence score is{' '}
            {r.tStat === null ? 'not measurable' : r.tStat.toFixed(2).replace('-', '−')}. After{' '}
            {report.trials} ideas the score has to be above {report.bar.toFixed(2)}, because trying
            more ideas makes a lucky result more likely.
          </StyledText>
        </Card>
      </Section>
      <View style={{ gap: 14 }}>
        {last ? (
          <Fold
            title="By period"
            note={`${pct(last.netPct)} in the ${last.label.replace('Next', 'last')}`}
          >
            <Table
              head={['', 'Result', 'Holding', 'Trades']}
              rows={[...x.parts, ...x.years].map((p) => ({
                label: p.label,
                cells: [
                  { text: pct(p.netPct), tone: p.netPct },
                  { text: pct(p.comparatorPct), tone: p.comparatorPct },
                  { text: count(p.trades) },
                ],
              }))}
            />
          </Fold>
        ) : null}
        {best && worst ? (
          <Fold
            title="By coin"
            note={`Best ${best.coin} ${usd(best.net, { signed: true })}, worst ${worst.coin} ${usd(worst.net, { signed: true })}`}
          >
            <Bars
              rows={x.coins.map((k) => ({
                label: k.coin,
                value: k.net,
                text: usd(k.net, { signed: true }),
              }))}
            />
          </Fold>
        ) : null}
        <Fold
          title="Where the money went"
          note={`${usd(r.dollars.move, { signed: true })} from prices, ${usd(total, { signed: true })} after costs`}
        >
          <Money
            rows={[
              ['Price moves', r.dollars.move],
              ['Spread', r.dollars.spread],
              ['Exchange fees', r.dollars.fees],
              ['Extra slippage allowance', r.dollars.floor],
              ['Funding', r.dollars.funding],
              // Trades still open on the last day count in the result, at that day's price.
              ...(r.stillOpen
                ? ([[`${r.stillOpen} still open`, total - r.dollars.net]] as [string, number][])
                : []),
              ['Result', total],
            ]}
          />
          <StyledText>
            Funding is the hourly payment between buyers and sellers of these futures. Together,
            fee, spread and slippage never count for less than {terms.floorPct.toFixed(2)}% each
            way.
          </StyledText>
        </Fold>
        {doubled ? (
          <Fold title="If costs were different" note={`${pct(doubled.netPct)} with doubled costs`}>
            <Table
              head={['', 'Result', 'Worst fall']}
              width={74}
              rows={x.stress.map((t) => ({
                label: t.label,
                cells: [{ text: pct(t.netPct), tone: t.netPct }, { text: pct(-t.maxDrawdownPct) }],
              }))}
            />
          </Fold>
        ) : null}
        {trace ? (
          <Fold
            title={trace.net > 0 ? 'Its best trade' : 'Its worst trade'}
            note={`${trace.coin} ${usd(trace.net, { signed: true })}${trace.net > 0 ? `. Without it, ${pct(x.withoutBestPct)}` : ''}`}
          >
            <View style={{ gap: 10 }}>
              <Step title="Signal" at={utcTime(trace.signalAt)} text={trace.why} />
              <Step
                title="Bought"
                at={utcTime(trace.entry.at)}
                text={`${count(trace.quantity)} ${trace.coin} at ${exact(trace.entry.price)}. The signal price was ${exact(trace.planned)}.`}
              />
              <Step
                title="Sold"
                at={utcTime(trace.exit.at)}
                text={`At ${exact(trace.exit.price)}. Reason: ${trace.exit.reason}.`}
              />
            </View>
            <Money
              cents
              rows={[
                ['Price move', trace.move],
                ['Spread', trace.spread],
                ['Fees and slippage', trace.costs],
                ['Funding', trace.funding],
                ['Result', trace.net],
              ]}
            />
          </Fold>
        ) : null}
        <Fold title="Why it might work" note={x.card.claim}>
          <View style={{ gap: 12 }}>
            <Step title="Who is on the other side" text={x.card.otherSide} />
            <Step title="Why it could keep happening" text={x.card.recurs} />
            <Step title="Why others leave it alone" text={x.card.persists} />
            <Step title="Another explanation" text={x.card.alternative} />
            <Step title="What would prove it wrong" text={x.card.falsifier} />
            {x.card.source ? <Source {...x.card.source} /> : null}
          </View>
        </Fold>
      </View>
      <Button
        secondary
        arrow
        label={active ? 'Open the paper bot' : 'Watch it with pretend money'}
        onPress={() => open({ kind: 'paper', rule: x.id })}
      />
    </Screen>
  )
}

function Step({ title, at, text }: { title: string; at?: string; text: string }) {
  const c = useColors()
  return (
    <View style={{ gap: 2 }}>
      <Text style={[s.label, { color: c.ink }]}>
        {title}
        {at ? <Text style={{ color: c.muted, fontWeight: '400' }}> · {at}</Text> : null}
      </Text>
      <StyledText>{text}</StyledText>
    </View>
  )
}

function Source({ label, url }: { label: string; url: string }) {
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Link
        label={`${label} ↗`}
        onPress={() => void WebBrowser.openBrowserAsync(url).catch(() => {})}
      />
    </View>
  )
}

function StudyPage({ data, back }: { data: Research; back: () => void }) {
  const c = useColors()
  const { study } = data.report
  const parts = data.exam ? [...study.parts, data.exam.study] : study.parts
  // Once the sealed period is open, it alone decides.
  const deciding = data.exam ? [data.exam.study] : study.parts
  const said = studyOutcome(deciding)
  const average = (net: number | null) =>
    net === null ? { text: '—' } : { text: pct(net / 100, 2), tone: net }
  return (
    <Screen back={back}>
      <Heading title={studyName} note={study.question} />
      <Card>
        <StyledText as="headline">{outcomes[said]}</StyledText>
        <StyledText as="body">{studyReason(deciding, study.settings.minimumEvents)}</StyledText>
        <StyledText>
          Funding is the hourly payment between buyers and sellers of these futures. It counts as
          high when it is above 90% of the past 90 days.
        </StyledText>
      </Card>
      {parts.map((p) => (
        <Section key={p.split} title={partName(p)} note={`${utcDay(p.from)} to ${utcDay(p.to)}`}>
          <Table
            head={['', 'Drops', 'Average']}
            width={70}
            rows={[
              {
                label: 'After high funding',
                cells: [{ text: count(p.high.count) }, average(p.high.net)],
              },
              {
                label: 'At other times',
                cells: [{ text: count(p.other.count) }, average(p.other.net)],
              },
            ]}
          />
          {p.outcome !== 'insufficient' &&
          p.difference !== null &&
          p.interval.low !== null &&
          p.interval.high !== null ? (
            <Card>
              <StyledText as="body">The difference is {pct(p.difference / 100, 2)}.</StyledText>
              <RangeBar
                low={p.interval.low / 100}
                value={p.difference / 100}
                high={p.interval.high / 100}
                format={(n) => pct(n, 2)}
              />
            </Card>
          ) : null}
        </Section>
      ))}
      <StyledText>
        Averages are for buying after each drop and selling four hours later, after costs.
        {said === 'insufficient'
          ? ' With so few drops, one more event could flip them, so they aren’t results yet.'
          : ''}
      </StyledText>
      <Button
        secondary
        label="Share the full report"
        icon={<Share2 size={18} color={c.ink} />}
        onPress={() => void Share.share({ message: study.text }).catch(() => {})}
      />
      <Fold title="Full report" note="Every count, range and check behind this answer">
        <Text selectable style={[s.small, { color: c.ink }]}>
          {study.text}
        </Text>
      </Fold>
    </Screen>
  )
}

function MethodPage({ data, back }: { data: Research; back: () => void }) {
  const c = useColors()
  const { report, terms, ledger, notes } = data
  const { controls, coverage, sealed } = report
  const checks = report.strategies.reduce((n, x) => n + x.integrity.checks, 0)
  const leaks = report.strategies.reduce((n, x) => n + x.integrity.leaks, 0)
  const gone = coverage.coins.filter((k) => k.lastAt !== null && k.lastAt < report.to - 86400)
  const sealedDays = Math.round((sealed.to - sealed.from) / 86400)
  const nameOf = (id: string) =>
    report.strategies.find((x) => x.id === id)?.name ?? (id === report.study.id ? studyName : id)
  const resultOf = (said: string | null) => (said ? (resultNames[said] ?? said) : 'No result')
  const row = {
    borderTopWidth: 1,
    borderColor: c.line,
    paddingVertical: 12,
    alignItems: 'flex-start',
  } as const
  return (
    <Screen back={back}>
      <Heading
        title="How these tests work"
        note="Rules and limits were fixed before any result was seen. Every idea tried is counted."
      />
      <Section title="Testing the test" note="These use invented prices, never market results.">
        <View>
          {[
            {
              title: 'Random prices',
              passed: controls.noise.passed / controls.noise.runs <= 0.05,
              text: `${controls.noise.passed} of ${controls.noise.runs} tests passed on prices with nothing to find.`,
            },
            {
              title: 'A planted edge',
              passed: controls.planted.found,
              text: `An edge worth ${(controls.planted.expectedBp / 100).toFixed(2)}% a trade was hidden in the prices. The test measured ${(controls.planted.measuredBp / 100).toFixed(2)}%.`,
            },
            {
              title: 'A cheating rule',
              passed: controls.cheater.caught > 0,
              text: controls.cheater.caught
                ? 'A rule that looks at the next hour was caught.'
                : 'A rule that looks at the next hour got through.',
            },
            {
              title: 'Later prices hidden',
              passed: leaks === 0,
              text: `${count(checks)} real decisions were repeated with later prices hidden. ${leaks ? count(leaks) : 'None'} changed.`,
            },
          ].map((x) => (
            <View key={x.title} style={[s.row, row]}>
              <Mark passed={x.passed} />
              <View style={{ flex: 1 }}>
                <Step title={x.title} text={x.text} />
              </View>
            </View>
          ))}
        </View>
      </Section>
      <Section title="What the test assumes">
        <View style={{ gap: 12 }}>
          <Step
            title="Coins"
            text={`The ${coverage.coins.length} most traded Kraken perpetual futures in May 2023, before the test begins.${gone.length ? ` ${gone.map((k) => k.coin).join(' and ')} were removed by the exchange later and still count.` : ''}`}
          />
          <Step
            title="Trades"
            text={`At most ${usd(terms.orderUsd)} each and ${terms.coins} coins at once, with no borrowing. Each one plans to lose no more than ${terms.lossPct}% of the account.`}
          />
          <Step
            title="Costs"
            text={`A ${terms.feePct.toFixed(2)}% fee each way, the spread, and funding. Fee, spread and slippage never count for less than ${terms.floorPct.toFixed(2)}% each way.`}
          />
          <Step
            title="Timing"
            text="Decisions use prices up to the hour. Orders fill about ten minutes later, at the price a $1,000 order would have paid."
          />
          <Step
            title="Stopping"
            text={`New trades pause after losing ${terms.dailyLossPct}% in a day and stop after a ${terms.haltPct}% fall from the high.`}
          />
        </View>
      </Section>
      <Section title="What it can’t show">
        <View style={{ gap: 8 }}>
          <StyledText>
            Prices are checked once an hour, so a fast fall can lose more than the plan allows.
          </StyledText>
          <StyledText>
            Today’s fee is applied to every year. Older fees may have been different.
          </StyledText>
          <StyledText>All prices come from one exchange, and some hours are missing.</StyledText>
        </View>
      </Section>
      <Section
        title="The sealed period"
        note={`${utcDay(sealed.from)} to ${utcDay(sealed.to)}, ${sealedDays} days`}
      >
        <StyledText as="body">
          {data.exam
            ? `${data.exam.reviewer} opened it on ${utcDay(Date.parse(data.exam.openedAt) / 1000)}. It can’t be used again.`
            : 'No strategy has been scored on these prices. If one passes every check, someone who didn’t write the rules can test it here once. Only then does it count as passed.'}
        </StyledText>
      </Section>
      <Section title="Data" note={`Fingerprint ${report.prints.data}`}>
        <Facts
          items={[
            { label: 'Price records', value: count(coverage.quotes), sub: 'every five minutes' },
            {
              label: 'Missing hours',
              value: `${((coverage.missingCloses / coverage.hours) * 100).toFixed(1)}%`,
              sub: `${count(coverage.missingCloses)} of ${count(coverage.hours)}`,
            },
            { label: 'Funding records', value: count(coverage.fundingHours), sub: 'hourly' },
            {
              label: 'Test time',
              value: `${(report.tookMs / 1000).toFixed(1)} s`,
              sub: `${count(report.replayedHours)} coin-hours`,
            },
          ]}
        />
      </Section>
      <Section title="Every idea tried" note="Added to a log that is never edited">
        <View>
          {ledger.map((x) => (
            <View key={x.trial} style={[s.row, row]}>
              <Text style={[s.small, { color: c.muted, width: 32 }]}>{x.trial}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[s.label, { color: c.ink }]}>
                  {nameOf(x.id)}
                  {x.version > 1 ? ` v${x.version}` : ''}
                </Text>
                <StyledText>
                  Registered {when(x.at)} · run {x.runs === 1 ? 'once' : `${x.runs} times`}
                </StyledText>
              </View>
              <Text style={[s.small, { color: c.ink, maxWidth: '34%', textAlign: 'right' }]}>
                {resultOf(x.result)}
              </Text>
            </View>
          ))}
        </View>
        {notes.map((x) => (
          <Step key={x.at} title="Note" at={when(x.at)} text={x.text} />
        ))}
      </Section>
    </Screen>
  )
}
