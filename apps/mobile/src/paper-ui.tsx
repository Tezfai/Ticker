import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native'
import { lengthName } from './agents'
import { apiOrigin } from './api'
import { usePreview } from './crypto-ui'
import { PairChart } from './pair-chart'
import {
  count,
  exact,
  localTime,
  type Paper,
  type PaperCommand,
  PaperRefused,
  type PaperRun,
  pairOf,
  parsePaper,
  pausedText,
  pct,
  type Research,
  runOf,
  sendPaper,
  strongest,
  usd,
} from './quant'
import { Card, Choice, Facts, Fold, Row, Section, StyledText, VerdictLabel } from './quant-parts'
import { Button, Checkmark, Heading, Link, Notice, Screen, s, useColors } from './ui'

export const statusNames: Record<Paper['status'], string> = {
  idle: 'Not running',
  damaged: 'Needs attention',
  running: 'Running',
  paused: 'New trades on hold',
  ending: 'Closing',
  finished: 'Finished',
}

/** Reads the bot every 30 seconds while shown, and sends the few commands it accepts. */
export function usePaper(attempt: number, enabled: boolean) {
  const [beat, tick] = useState(0)
  const { data, note, loading } = usePreview('quant/bot', parsePaper, attempt + beat, enabled)
  const [sent, setSent] = useState<{ view: Paper; over: Paper | undefined }>()
  const [busy, setBusy] = useState<PaperCommand['action'] | null>(null)
  const [error, warn] = useState('')
  const latest = useRef(data)
  latest.current = data
  useEffect(() => {
    if (!enabled) return
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') tick((n) => n + 1)
    }, 30000)
    return () => clearInterval(timer)
  }, [enabled])

  async function send(command: PaperCommand) {
    if (busy) return false
    setBusy(command.action)
    warn('')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 30000)
    try {
      const view = await sendPaper(apiOrigin(), command, controller.signal)
      setSent({ view, over: latest.current })
      return true
    } catch (e) {
      warn(
        e instanceof PaperRefused
          ? e.message
          : 'Couldn’t reach the paper bot. Check the status before trying again.',
      )
      return false
    } finally {
      clearTimeout(timer)
      setBusy(null)
      // The bot acts just after it answers, so look again soon.
      setTimeout(() => tick((n) => n + 1), 2500)
    }
  }
  // An answer to a command stands until the next read replaces it.
  const view = sent && sent.over === data ? sent.view : data
  // The half-minute looks stay silent. Only the first load shows a spinner.
  return { view, note, loading: loading && !view, busy, error, send }
}
export type PaperHandle = ReturnType<typeof usePaper>

const lengths = [30, 90, 180, 365].map((days) => ({ key: days, label: lengthName(days) }))

export function PaperPage({
  research,
  paper,
  rule,
  back,
  refresh,
  refreshing,
}: {
  research: Research | null
  paper: PaperHandle
  rule?: string
  back: () => void
  refresh: () => void
  refreshing: boolean
}) {
  const c = useColors()
  const { view, note, loading, error } = paper
  const run = runOf(view)
  const [another, setAnother] = useState(false)
  const setup = view?.status === 'idle' || (run?.status === 'finished' && another)
  return (
    <Screen back={back} onRefresh={refresh} refreshing={refreshing}>
      <Heading
        title="Paper bot"
        note="Checks live Kraken prices every hour and trades pretend money by the same rules as the test. It has no exchange account and can’t place a real order."
      />
      {note ? <Notice message={note} /> : null}
      {error ? <Notice message={error} /> : null}
      {!view ? (
        loading ? (
          <ActivityIndicator color={c.accent} />
        ) : null
      ) : view.status === 'damaged' ? (
        <Notice message="Its log can’t be read, so it has stopped and won’t guess. It is in private-data/trading-agent/paper on your computer. Restore the file, or move that folder elsewhere to start over." />
      ) : setup ? (
        <Setup
          research={research}
          paper={paper}
          rule={rule}
          started={() => setAnother(false)}
          cancel={run ? () => setAnother(false) : undefined}
        />
      ) : run ? (
        <Active
          key={run.startedAt}
          run={run}
          paper={paper}
          research={research}
          again={() => setAnother(true)}
        />
      ) : null}
    </Screen>
  )
}

function Setup({
  research,
  paper,
  rule,
  started,
  cancel,
}: {
  research: Research | null
  paper: PaperHandle
  rule?: string
  started: () => void
  cancel?: () => void
}) {
  const c = useColors()
  const strategies = research?.report.strategies ?? []
  const [picked, pick] = useState<string>()
  const [days, setDays] = useState(90)
  const x = strategies.find((k) => k.id === (picked ?? rule)) ?? strongest(strategies)
  if (!research || !x)
    return <Notice message="Test the strategies on past prices before starting a run." />
  const { terms } = research
  const observing = x.verdict !== 'accepted'
  const monthly = (x.result.trades / x.result.days) * 30
  const expected = Math.round((monthly * days) / 30)
  const enough = 100
  return (
    <>
      <Section title="Strategy">
        <View accessibilityRole="radiogroup">
          {strategies.map((k) => (
            <Pressable
              key={k.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: k.id === x.id }}
              onPress={() => pick(k.id)}
              style={({ pressed }) => [
                s.row,
                {
                  borderTopWidth: 1,
                  borderColor: c.line,
                  paddingVertical: 12,
                  opacity: pressed ? 0.65 : 1,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <View style={[s.row, { flexWrap: 'wrap', rowGap: 2 }]}>
                  <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>{k.name}</Text>
                  <VerdictLabel verdict={k.verdict} />
                </View>
                <StyledText>{k.summary}</StyledText>
              </View>
              <Checkmark selected={k.id === x.id} />
            </Pressable>
          ))}
        </View>
      </Section>
      <Section title="Length">
        <Choice options={lengths} value={days} onChange={setDays} />
      </Section>
      <Card>
        <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>
          {observing ? 'This is an observation run' : 'Before you start'}
        </Text>
        {observing ? (
          <Text style={[s.body, { color: c.ink }]}>
            {x.name} {x.verdict === 'rejected' ? 'was rejected' : 'still needs a reviewer'}.{' '}
            {x.reason} A good month here wouldn’t change that.
          </Text>
        ) : null}
        <StyledText>
          Expect about {expected} trades in {lengthName(days)}, going by the test.
          {expected < enough ? ` That is fewer than the ${enough} needed to judge a strategy.` : ''}
        </StyledText>
        <StyledText>
          It starts with {usd(terms.equity)} of pretend money, buys at most {usd(terms.orderUsd)} at
          a time and holds up to {terms.coins} coins. New trades stop after a {terms.haltPct}% fall
          from the high.
        </StyledText>
        <StyledText>
          It only works while the Ticker API runs on your computer, so keep that on for the whole
          run. After {terms.silenceHours} hours without a check, new trades wait until you resume
          them.
        </StyledText>
      </Card>
      {research.current ? null : (
        <Notice message="The rules changed after the last test. Run “npm run quant -- run” on your computer first." />
      )}
      <View style={{ gap: 6 }}>
        <Button
          label={observing ? 'Start observation run' : 'Start paper run'}
          busy={paper.busy === 'start'}
          disabled={!research.current || !!paper.busy}
          onPress={() =>
            void paper.send({ action: 'start', rule: x.id, days }).then((ok) => ok && started())
          }
        />
        {cancel ? <Link label="Back to the last run" onPress={cancel} /> : null}
      </View>
    </>
  )
}

const amount = (net: number, percent: number) =>
  `${usd(net, { signed: true, cents: true })} (${pct(percent, 2)})`

function Active({
  run,
  paper,
  research,
  again,
}: {
  run: PaperRun
  paper: PaperHandle
  research: Research | null
  again: () => void
}) {
  const c = useColors()
  const [ending, confirm] = useState(false)
  const pair = useMemo(() => pairOf(run.curve, run.start), [run.curve, run.start])
  const { evidence, totals } = run
  const open = run.status !== 'finished'
  const { busy, send } = paper
  // One switch for new trades: lift whatever holds them back, or hold them back.
  const change = run.stopped ? 'allow' : run.halted ? 'resume' : 'stop'
  const [every, showEvery] = useState(false)
  const trades = every ? run.trades : run.trades.slice(0, 5)
  return (
    <>
      {evidence.verdict === 'accepted' ? null : (
        <StyledText>
          Observation run. {run.name}{' '}
          {evidence.verdict === 'rejected' ? 'was rejected in testing' : 'still needs a reviewer'},
          and this run can’t change that.
        </StyledText>
      )}
      <Card>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.label, { color: c.ink, fontSize: 17 }]}>{run.name}</Text>
          <Text style={[s.small, { color: c.muted }]}>{statusNames[run.status]}</Text>
        </View>
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
            {usd(run.equity, { cents: true })}
          </Text>
          <StyledText>
            Pretend money · {open ? `prices from ${localTime(run.valuedAt)}` : 'final value'}
          </StyledText>
        </View>
        {run.curve.length > 1 ? (
          <PairChart
            pair={pair}
            names={['This run', 'Just holding']}
            label="Paper run compared with just holding"
            at={(i) => localTime(run.curve[i][0])}
            rest={[localTime(run.curve[0][0]), localTime(run.valuedAt)]}
            format={(n) => pct(n, 2)}
          />
        ) : (
          <StyledText>The chart starts after the first hourly check.</StyledText>
        )}
        {run.status === 'paused' ? (
          <Text style={[s.body, { color: c.ink }]}>{pausedText(run, research?.terms)}</Text>
        ) : null}
        {run.status === 'ending' ? (
          <StyledText>Selling what is left at live prices, then it stops.</StyledText>
        ) : null}
        {run.nextCheckAt ? <StyledText>Next check {localTime(run.nextCheckAt)}</StyledText> : null}
        {run.trouble && open ? <Notice message={`${run.trouble.text}. It keeps trying.`} /> : null}
        {open && run.status !== 'ending' && run.halted !== 'changed' ? (
          <Button
            secondary={change === 'stop'}
            label={`${{ stop: 'Stop', allow: 'Allow', resume: 'Resume' }[change]} new trades`}
            busy={busy === change}
            disabled={!!busy}
            onPress={() => void send({ action: change })}
          />
        ) : null}
      </Card>
      <Facts
        items={[
          {
            label: 'Closed trades',
            value: count(totals.trades),
            sub: totals.trades ? `${count(totals.wins)} made money` : 'none yet',
          },
          {
            label: 'Closed result',
            value: usd(totals.net, { signed: true, cents: true }),
            sub: `${usd(-totals.costs, { cents: true })} costs`,
            tone: totals.net,
          },
          {
            label: 'Below its high',
            value: pct(-run.drawdownPct, 2),
            sub: `test’s worst ${pct(-evidence.maxDrawdownPct)}`,
          },
          {
            label: 'Hourly checks',
            value: count(run.checks),
            sub: run.missed ? `${count(run.missed)} missed` : 'none missed',
          },
        ]}
      />
      {open ? (
        <Section
          title="Holding now"
          note={
            run.positions.length
              ? `${Math.round(run.investedPct)}% invested. ${usd(run.riskUsd)} planned loss if every stop is hit.`
              : 'Nothing yet. It waits for its signal.'
          }
        >
          {run.positions.length || run.waiting.length ? (
            <View>
              {run.positions.map((p) => (
                <Row
                  key={p.coin}
                  title={`${p.coin} ${p.name === p.coin ? '' : p.name}`.trim()}
                  side={amount(p.net, p.netPct)}
                  tone={p.net}
                  lines={[
                    `${count(p.quantity)} bought at ${exact(p.entry)}, now ${exact(p.price)}`,
                    `Sells below ${exact(p.stop)}. Planned loss there is ${usd(p.risk)}.`,
                    p.why,
                    p.leaving ? 'Selling now.' : `Since ${localTime(p.openedAt)}`,
                  ]}
                />
              ))}
              {run.waiting.map((w) => (
                <Row
                  key={`waiting-${w.coin}`}
                  title={w.coin}
                  side="Waiting"
                  lines={[`Buying ${count(w.quantity)} near ${exact(w.price)}`]}
                />
              ))}
            </View>
          ) : null}
        </Section>
      ) : null}
      {open && run.watch.length ? (
        <Section
          title="Watching"
          note={run.watchedAt ? `Prices at ${localTime(run.watchedAt)}` : undefined}
        >
          <View>
            {run.watch.map((w) => (
              <Row key={w.coin} title={w.coin} side={exact(w.price)} lines={[w.text]} />
            ))}
          </View>
        </Section>
      ) : null}
      {run.trades.length ? (
        <Section
          title="Closed trades"
          note={
            totals.overPlan
              ? `${count(totals.overPlan)} lost more than planned, usually after a price jump.`
              : undefined
          }
        >
          <View>
            {trades.map((t) => (
              <Row
                key={`${t.coin}-${t.openedAt}`}
                title={t.coin}
                side={amount(t.net, t.netPct)}
                tone={t.net}
                lines={[
                  `${exact(t.entry)} to ${exact(t.exit)}. ${t.reason}.`,
                  `Signal price ${exact(t.planned)}, costs ${usd(t.costs, { cents: true })}`,
                  `${localTime(t.openedAt)} to ${localTime(t.closedAt)}`,
                ]}
              />
            ))}
          </View>
          {trades.length < run.trades.length ? (
            <Link
              label={`Show ${totals.trades > run.trades.length ? 'the last' : 'all'} ${run.trades.length}`}
              onPress={() => showEvery(true)}
            />
          ) : null}
        </Section>
      ) : null}
      <Fold title="Activity" note={run.activity[0]?.text ?? 'Nothing yet.'}>
        <StyledText>
          Every decision is saved before it is acted on. A repeated skip shows once a day.
        </StyledText>
        <View style={{ gap: 10 }}>
          {run.activity.map((a) => (
            <View key={`${a.at}-${a.text}`} style={{ gap: 1 }}>
              <Text style={[s.small, { color: c.ink }]}>{a.text}</Text>
              <StyledText>{localTime(a.at)}</StyledText>
            </View>
          ))}
        </View>
      </Fold>
      {run.status === 'finished' ? (
        <Button label="Start another run" onPress={again} />
      ) : run.status === 'ending' ? null : ending ? (
        <Card>
          <Text style={[s.body, { color: c.ink }]}>
            End this run? It sells everything at live prices and can’t be restarted.
          </Text>
          <Button
            label="End run"
            busy={busy === 'end'}
            disabled={!!busy}
            onPress={() => void send({ action: 'end' }).then(() => confirm(false))}
          />
          <Link label="Keep it running" onPress={() => confirm(false)} />
        </Card>
      ) : (
        <View style={{ gap: 6 }}>
          <StyledText>Ends by itself {localTime(run.expiresAt)}</StyledText>
          <Link label="End this run now" disabled={!!busy} onPress={() => confirm(true)} />
        </View>
      )}
    </>
  )
}
