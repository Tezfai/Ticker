import ChevronRight from 'lucide-react-native/icons/chevron-right'
import CircleCheck from 'lucide-react-native/icons/circle-check'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Pressable, Text, View } from 'react-native'
import {
  bestLength,
  brief,
  compareText,
  type Desk,
  enoughDays,
  enoughTrades,
  type Followed,
  type Following,
  followText,
  isOver,
  isSame,
  lengthName,
  lengthText,
  type Proposal,
  parseDesk,
  parseFollow,
  progressOf,
  type Round,
  sendAgents,
  sendCoach,
  sendFollow,
  sentence,
  stages,
  stateOf,
  verdictText,
} from './agents'
import { apiOrigin } from './api'
import { when } from './crypto'
import { usePreview } from './crypto-ui'
import { type Draft, describe, FlexRefused, reasonText } from './flex'
import type { FlexPage } from './flex-ui'
import { PairChart } from './pair-chart'
import { count, exact, localTime, pairOf, pct, usd } from './quant'
import { Card, Checks, Choice, Facts, Row, Section, StyledText } from './quant-parts'
import { Button, Field, Heading, Link, Notice, Screen, s, useColors } from './ui'

type Open = (page: FlexPage) => void
type Test = (draft: Draft) => void

/** Reads one lab page again and again while it shows, and sends what its buttons ask for. */
function useLive<T>(
  path: string,
  parse: (v: unknown) => T,
  attempt: number,
  enabled: boolean,
  every: (data: T | undefined) => number,
) {
  const [beat, tick] = useState(0)
  const { data, note, loading } = usePreview(path, parse, attempt + beat, enabled)
  const [sent, setSent] = useState<{ view: T; over: T | undefined }>()
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const latest = useRef(data)
  latest.current = data
  // An answer to a button stands until the next read replaces it.
  const view = sent && sent.over === data ? sent.view : data
  const pause = every(view)
  useEffect(() => {
    if (!enabled) return
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') tick((n) => n + 1)
    }, pause)
    return () => clearInterval(timer)
  }, [enabled, pause])
  useEffect(() => {
    if (!enabled) warn('')
  }, [enabled])

  async function send(ask: (origin: string | undefined, signal: AbortSignal) => Promise<T>) {
    if (busy) return
    setBusy(true)
    warn('')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 60000)
    try {
      const next = await ask(apiOrigin(), controller.signal)
      setSent({ view: next, over: latest.current })
      return next
    } catch (e) {
      warn(e instanceof FlexRefused ? e.message : 'Couldn’t reach the Ticker API. Try again.')
    } finally {
      clearTimeout(timer)
      setBusy(false)
    }
  }
  return { view, note, loading: loading && !view, busy, error, send }
}

export const useAgents = (attempt: number, enabled: boolean) =>
  useLive<Desk>('quant/agents', parseDesk, attempt, enabled, (d) => (d?.now ? 1500 : 60000))
export type AgentsHandle = ReturnType<typeof useAgents>

export const useFollow = (attempt: number, enabled: boolean) =>
  useLive<Following>('quant/follow', parseFollow, attempt, enabled, (d) =>
    // While old prices are still arriving, look again soon.
    d?.runs.some((r) => r.catchingUp) ? 5000 : 60000,
  )
export type FollowHandle = ReturnType<typeof useFollow>

function Title({ text, side }: { text: string; side?: string }) {
  const c = useColors()
  return (
    <View style={s.row}>
      <StyledText as="title">{text}</StyledText>
      {side ? <Text style={[s.small, { color: c.muted }]}>{side}</Text> : null}
      <ChevronRight size={17} color={c.muted} />
    </View>
  )
}

export function AgentsPage({
  agents,
  ideas,
  back,
  open,
  refresh,
}: {
  agents: AgentsHandle
  /** Ideas the reader has tried, which raise the bar for luck here too. */
  ideas: number
  back: () => void
  open: Open
  refresh: () => void
}) {
  const c = useColors()
  const [topic, setTopic] = useState('')
  const { view, note, loading, busy, error, send } = agents
  const [latest, ...older] = view?.runs ?? []
  const spent = view ? view.allowance.left < 3 : false
  return (
    <Screen back={back} onRefresh={refresh} refreshing={loading}>
      <Heading
        title="Research agents"
        note="A researcher suggests up to three ideas. Code tests each one like your own. Then a skeptic looks for reasons the result is just luck."
      />
      {note ? <Notice message={note} /> : null}
      {error ? <Notice message={error} /> : null}
      {!view && loading ? <ActivityIndicator color={c.accent} /> : null}
      {view && !view.ready ? (
        <StyledText>
          The agents need an AI key on the computer that runs Ticker. The README explains how to add
          one. The flex bot works without it.
        </StyledText>
      ) : null}
      {view && !view.prices ? (
        <StyledText>There are no past prices to test on yet.</StyledText>
      ) : null}
      {view?.now ? <Working now={view.now} /> : null}
      {view?.ready && view.prices && !view.now ? (
        <View style={{ gap: 12 }}>
          <Field
            label="What should they look into?"
            placeholder="Optional, such as big crashes"
            value={topic}
            onChangeText={setTopic}
            maxLength={200}
            autoCapitalize="sentences"
            autoCorrect
            returnKeyType="done"
          />
          <Button
            label="Find ideas"
            busy={busy}
            disabled={busy || spent}
            onPress={() =>
              void send((origin, signal) => sendAgents(origin, { topic, ideas }, signal))
            }
          />
          <StyledText>
            {spent
              ? `Today’s limit of ${view.allowance.limit} AI calls is used up. It starts again tomorrow.`
              : `Uses two to four AI calls. ${view.allowance.left} of ${view.allowance.limit} are left today.`}
          </StyledText>
        </View>
      ) : null}
      {latest && !latest.working ? <RoundView round={latest} open={open} /> : null}
      {older.length ? (
        <Section title="Earlier">
          {older.map((r) => (
            <RoundView key={r.id} round={r} open={open} small />
          ))}
        </Section>
      ) : null}
      {view ? (
        <StyledText>
          They have tried {count(view.trials)} {view.trials === 1 ? 'idea' : 'ideas'} so far, and
          each one raises the bar for luck. Failures are kept. The agents can’t change a test, start
          a run or place an order.
        </StyledText>
      ) : null}
    </Screen>
  )
}

function Working({ now }: { now: NonNullable<Desk['now']> }) {
  const c = useColors()
  const at = stages.findIndex((x) => x.key === now.stage)
  return (
    <Card>
      {stages.map((x, i) => (
        <View
          key={x.key}
          accessible
          accessibilityLabel={`${x.title}, ${i < at ? 'done' : i === at ? 'working' : 'waiting'}`}
          style={[s.row, { alignItems: 'flex-start', opacity: i > at ? 0.5 : 1 }]}
        >
          <View style={{ width: 20, alignItems: 'center', paddingTop: 1 }}>
            {i < at ? <CircleCheck size={18} color={c.accent} /> : null}
            {i === at ? <ActivityIndicator size="small" color={c.accent} /> : null}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.label, { color: c.ink }]}>
              {x.title}
              {i === at && now.stage === 'testing' && now.of > 1
                ? ` · ${Math.min(now.of, now.done + 1)} of ${now.of}`
                : ''}
            </Text>
            <StyledText>{x.text}</StyledText>
          </View>
        </View>
      ))}
    </Card>
  )
}

function RoundView({ round, open, small = false }: { round: Round; open: Open; small?: boolean }) {
  const said = brief(round)
  const about = [when(round.at), round.topic].filter(Boolean).join(' · ')
  const cards = round.proposals.map((p) => (
    <Card
      key={p.trial}
      onPress={() => open({ kind: 'flex-idea', trial: p.trial })}
      hint="Opens the idea, its test and the doubts"
    >
      <Title text={p.name} side={verdictText(p)} />
      <StyledText>{describe(p.strategy)}</StyledText>
      {p.result ? (
        <StyledText>
          Result {pct(p.result.netPct)}. Just holding made {pct(p.result.holdPct)}.
        </StyledText>
      ) : null}
    </Card>
  ))
  if (small)
    return (
      <View style={{ gap: 10 }}>
        <StyledText>{about}</StyledText>
        {cards.length ? cards : <StyledText as="body">{said.title}</StyledText>}
      </View>
    )
  return (
    <>
      <Card>
        <StyledText>{about}</StyledText>
        <StyledText as="headline">{said.title}</StyledText>
        <StyledText as="body">{said.text}</StyledText>
      </Card>
      {cards.length ? <View style={{ gap: 12 }}>{cards}</View> : null}
    </>
  )
}

/** One proposal: what it does, how it did, and every reason to doubt it. */
export function IdeaPage({
  agents,
  trial,
  back,
  test,
}: {
  agents: AgentsHandle
  trial: string
  back: () => void
  test: Test
}) {
  const round = agents.view?.runs.find((r) => r.proposals.some((p) => p.trial === trial))
  const p = round?.proposals.find((k) => k.trial === trial)
  if (!round || !p)
    return (
      <Screen back={back}>
        <Notice message={agents.note || 'This idea is no longer listed.'} />
      </Screen>
    )
  const passed = p.verdict === 'passed'
  return (
    <Screen
      back={back}
      action={
        p.verdict === 'blocked' ? null : (
          <Button
            label="See the full test"
            onPress={() => test({ name: p.name, idea: p.strategy })}
          />
        )
      }
    >
      <Heading title={p.name} note={describe(p.strategy)} />
      <Card>
        <StyledText>{verdictText(p)}</StyledText>
        <StyledText as="headline">
          {passed
            ? 'It passed every check.'
            : p.verdict === 'rejected'
              ? 'It didn’t pass.'
              : verdictText(p)}
        </StyledText>
        <StyledText as="body">
          {passed ? 'That is rare, and it still only describes the past.' : p.reason}
        </StyledText>
        {p.result ? (
          <StyledText>
            Result {pct(p.result.netPct)} after costs. Just holding made {pct(p.result.holdPct)}.
          </StyledText>
        ) : null}
      </Card>
      {p.checks.length ? <Doubts p={p} heard={round.skeptic} /> : null}
      <Section title="The researcher’s idea" note="A guess, written before the test.">
        <View>
          {[
            ['What should happen', p.claim],
            ['Who might be on the other side', p.why.other],
            ['Why it would happen again', p.why.recur],
            ['Why it might last', p.why.persist],
            ['What would prove it wrong', p.wrongIf],
          ].flatMap(([title, line]) =>
            line ? [<Row key={title} title={title} lines={[sentence(line)]} />] : [],
          )}
        </View>
      </Section>
      {p.checks.length ? (
        <Section
          title="Checks"
          note={
            p.ideas
              ? `The bar for luck counts all ${count(p.ideas)} ideas tried so far.`
              : undefined
          }
        >
          <Checks items={p.checks} />
        </Section>
      ) : null}
    </Screen>
  )
}

function Doubts({ p, heard }: { p: Proposal; heard: boolean }) {
  return (
    <Section
      title="The skeptic’s doubts"
      note="Written by AI from the test’s numbers. It can’t change the result."
    >
      {p.doubts.length ? (
        <View>
          {p.doubts.map((d, i) => (
            <Row key={d} title={i ? 'Another doubt' : 'Strongest doubt'} lines={[d]} />
          ))}
        </View>
      ) : (
        <StyledText>
          {heard
            ? 'It added nothing that the checks don’t already show.'
            : 'The skeptic didn’t answer this time. The checks don’t depend on it.'}
        </StyledText>
      )}
    </Section>
  )
}

/** Strategies being followed, for the flex bot's front page. */
export function FollowRows({ follow, open }: { follow: FollowHandle; open: Open }) {
  const runs = follow.view?.runs ?? []
  if (!runs.length) return null
  return (
    <Section title="On live prices" note="Pretend money, real prices.">
      <View>
        {runs.map((r) => (
          <Pressable
            key={r.id}
            accessibilityRole="button"
            accessibilityHint="Opens the live result"
            onPress={() => open({ kind: 'flex-follow', id: r.id })}
            style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
          >
            <Row
              title={r.name}
              side={r.result ? pct(r.result.netPct, 2) : stateOf(r)}
              tone={r.result?.netPct}
              lines={[
                r.result
                  ? `${stateOf(r)} · just holding ${pct(r.result.holdPct, 2)}`
                  : followText(r),
              ]}
            />
          </Pressable>
        ))}
      </View>
    </Section>
  )
}

/** The reader's own approval, and the only way anything starts on live prices. */
export function FollowStart({
  follow,
  draft,
  ideas,
  failed,
  pace,
  open,
}: {
  follow: FollowHandle
  draft: Draft
  ideas: number
  failed: number
  /** Trades and days of the test, for what to expect. */
  pace: { trades: number; days: number }
  open: Open
}) {
  const { view, busy, error, send } = follow
  const lengths = view?.days ?? []
  const [picked, pick] = useState<number>()
  const days = picked ?? bestLength(lengths, pace)
  const running = view?.runs.find((r) => !isOver(r) && isSame(r, draft.idea))
  if (running)
    return (
      <Card
        onPress={() => open({ kind: 'flex-follow', id: running.id })}
        hint="Opens the live result"
      >
        <Title text="On live prices" side={stateOf(running)} />
        <StyledText>{followText(running)}</StyledText>
      </Card>
    )
  async function start() {
    const known = new Set(view?.runs.map((r) => r.id))
    const next = await send((origin, signal) =>
      sendFollow(
        origin,
        {
          action: 'start',
          name: draft.name,
          strategy: draft.idea,
          ideas: Math.max(1, ideas),
          days,
        },
        signal,
      ),
    )
    const mine = next?.runs.find((r) => !known.has(r.id))
    if (mine) open({ kind: 'flex-follow', id: mine.id })
  }
  return (
    <Section
      title="Try it on live prices"
      note="Prices it has never seen are the fairest test. Pick how long to follow it with a pretend $1,000. It can’t place a real order."
    >
      {lengths.length ? (
        <>
          <View accessibilityRole="radiogroup">
            <Choice
              options={lengths.map((d) => ({ key: d, label: lengthName(d) }))}
              value={days}
              onChange={pick}
            />
          </View>
          <StyledText as="body">{lengthText(lengths, days, pace)}</StyledText>
        </>
      ) : null}
      {failed ? (
        <StyledText>
          It failed {failed} {failed === 1 ? 'check' : 'checks'}, so treat this as watching, not
          proof. One good month wouldn’t change that.
        </StyledText>
      ) : null}
      {error ? <Notice message={error} /> : null}
      <Button
        secondary
        label="Follow it"
        busy={busy}
        disabled={busy || !lengths.length}
        onPress={() => void start()}
      />
      <StyledText>
        Its rules are fixed from then on. You can make the run longer or stop it at any time, and
        your computer doesn’t have to stay on.
      </StyledText>
    </Section>
  )
}

export function FollowPage({
  follow,
  id,
  back,
  test,
}: {
  follow: FollowHandle
  id: string
  back: () => void
  test: Test
}) {
  const c = useColors()
  const r = follow.view?.runs.find((k) => k.id === id)
  if (!r)
    return (
      <Screen back={back}>
        {follow.loading ? (
          <ActivityIndicator color={c.accent} />
        ) : (
          <Notice message={follow.note || 'This run is no longer listed.'} />
        )}
      </Screen>
    )
  return <LiveRun r={r} follow={follow} back={back} test={test} />
}

function LiveRun({
  r,
  follow,
  back,
  test,
}: {
  r: Followed
  follow: FollowHandle
  back: () => void
  test: Test
}) {
  const c = useColors()
  const [ending, confirm] = useState(false)
  const [shown, show] = useState(5)
  const { result, evidence } = r
  const pair = useMemo(() => pairOf(result?.curve ?? [], r.start), [result, r.start])
  const live = !isOver(r)
  return (
    <Screen back={back}>
      <Heading title={r.name} note={describe(r.strategy)} />
      {follow.error ? <Notice message={follow.error} /> : null}
      {r.trouble ? <Notice message={r.trouble} /> : null}
      <Card>
        <StyledText>
          {stateOf(r)} · {lengthName(r.days)}
          {r.days > r.firstDays ? `, at first ${lengthName(r.firstDays)}` : ''} · pretend money
        </StyledText>
        <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
          {usd(result?.value ?? r.start, { cents: true })}
        </Text>
        {result && result.curve.length < 3 ? (
          <StyledText as="body">
            {pct(result.netPct, 2)} so far. Just holding made {pct(result.holdPct, 2)}.
          </StyledText>
        ) : null}
        {result && result.curve.length > 2 ? (
          <PairChart
            pair={pair}
            names={['This strategy', 'Just holding']}
            label="Your strategy compared with just holding on live prices"
            at={(i) => localTime(result.curve[i][0])}
            rest={[localTime(result.curve[0][0]), localTime(result.checkedAt)]}
            format={(n) => pct(n, 2)}
          />
        ) : null}
        <StyledText>{followText(r)}</StyledText>
        {r.gone.length ? (
          <StyledText>Left out because Kraken removed it: {r.gone.join(', ')}.</StyledText>
        ) : null}
      </Card>
      {r.catchingUp && !result ? null : <Progress r={r} />}
      {result ? (
        <Facts
          items={[
            {
              label: 'Finished trades',
              value: count(result.trades),
              sub: result.trades ? `${count(result.wins)} made money` : 'none yet',
            },
            {
              label: 'Costs so far',
              value: usd(result.costs, { cents: true }),
              sub: 'included above',
            },
          ]}
        />
      ) : null}
      <Section title="Against its test">
        <StyledText as="body">{compareText(r)}</StyledText>
        <StyledText>
          The test made {pct(evidence.netPct)} while holding made {pct(evidence.holdPct)}, and it
          passed {evidence.passed} of {evidence.checks} checks.
        </StyledText>
      </Section>
      {result?.open.length ? (
        <Section title="Holding now">
          <View>
            {result.open.map((t) => (
              <Row
                key={`${t.coin}-${t.openedAt}`}
                title={t.coin}
                side={pct(t.netPct, 2)}
                tone={t.netPct}
                lines={[
                  `Bought at ${exact(t.entry)}, now ${exact(t.price)}`,
                  `Since ${localTime(t.openedAt)}`,
                ]}
              />
            ))}
          </View>
        </Section>
      ) : null}
      {result?.closed.length ? (
        <Section title="Finished trades">
          <View>
            {result.closed.slice(0, shown).map((t) => (
              <Row
                key={`${t.coin}-${t.openedAt}`}
                title={t.coin}
                side={pct(t.netPct, 2)}
                tone={t.netPct}
                lines={[
                  `Bought at ${exact(t.entry)}, sold at ${exact(t.exit)}`,
                  `${localTime(t.closedAt)} · ${reasonText(r.strategy, t.reason)}`,
                ]}
              />
            ))}
          </View>
          {result.closed.length > shown ? (
            <Link label="Show more trades" onPress={() => show(shown + 20)} />
          ) : null}
        </Section>
      ) : null}
      {follow.view?.coach && (live || (result?.trades ?? 0) >= needed) ? (
        <Coach r={r} follow={follow} test={test} />
      ) : null}
      {live ? <Longer r={r} follow={follow} /> : null}
      {live ? (
        ending ? (
          <Card>
            <StyledText as="body">
              Stop following it? Its result stays here, and it can’t be continued.
            </StyledText>
            <Button
              label="Stop following"
              busy={follow.busy}
              disabled={follow.busy}
              onPress={() =>
                void follow
                  .send((origin, signal) =>
                    sendFollow(origin, { action: 'stop', id: r.id }, signal),
                  )
                  .then(() => confirm(false))
              }
            />
            <Link label="Keep following" onPress={() => confirm(false)} />
          </Card>
        ) : (
          <Link label="Stop following" onPress={() => confirm(true)} />
        )
      ) : null}
      <StyledText>
        Its rules were fixed before its first hour. Every hour is then worked out from Kraken’s
        public prices, so it also catches up after your computer was off. None of this is investment
        advice.
      </StyledText>
    </Screen>
  )
}

/** How much evidence is in. The colour stays neutral, because more evidence is not a better result. */
function Progress({ r }: { r: Followed }) {
  const c = useColors()
  const p = progressOf(r)
  const bars = [
    { label: 'Days', now: p.days, of: enoughDays },
    { label: 'Finished trades', now: p.trades, of: enoughTrades },
  ]
  return (
    <Section title={p.title} note={p.text}>
      {bars.map(({ label, now, of }) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${count(now)}, at least ${of} needed`}
          style={{ gap: 6 }}
        >
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[s.small, { color: c.ink }]}>{label}</Text>
            <Text style={[s.small, { color: c.muted, fontVariant: ['tabular-nums'] }]}>
              {now < of ? `${count(now)} of ${of}` : `${count(now)}, enough`}
            </Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.line, overflow: 'hidden' }}>
            <View
              style={{
                width: `${Math.min(100, (now / of) * 100)}%`,
                height: 6,
                borderRadius: 3,
                backgroundColor: c.ink,
              }}
            />
          </View>
        </View>
      ))}
    </Section>
  )
}

/** More time for an open run. Its rules and its result so far stay as they are. */
function Longer({ r, follow }: { r: Followed; follow: FollowHandle }) {
  const [asking, ask] = useState(false)
  const lengths = (follow.view?.days ?? []).filter((d) => d > r.days)
  if (!lengths.length) return null
  if (!asking) return <Link label="Make it longer" onPress={() => ask(true)} />
  return (
    <Card>
      <StyledText as="body">
        How long should it run in total, counted from its first day? This can’t be shortened again,
        but you can always stop it.
      </StyledText>
      {lengths.map((days) => (
        <Button
          key={days}
          secondary
          label={lengthName(days)}
          disabled={follow.busy}
          onPress={() =>
            void follow
              .send((origin, signal) =>
                sendFollow(origin, { action: 'extend', id: r.id, days }, signal),
              )
              .then((ok) => ok && ask(false))
          }
        />
      ))}
      <Link label={`Keep ${lengthName(r.days)}`} onPress={() => ask(false)} />
    </Card>
  )
}

const needed = 5

/** The coach compares live trades with the test and may suggest one thing to test next. */
function Coach({ r, follow, test }: { r: Followed; follow: FollowHandle; test: Test }) {
  const { review } = r
  const trades = r.result?.trades ?? 0
  return (
    <Section title="Coach" note="AI that compares this run with its test. It can’t change the run.">
      {review ? (
        <Card>
          <StyledText>{when(review.at)}</StyledText>
          <StyledText as="body">{review.saw}</StyledText>
          {review.strategy && review.change ? (
            <>
              <StyledText as="body">Worth testing: {review.change}</StyledText>
              <Button
                secondary
                label="Test that change"
                onPress={() =>
                  review.strategy &&
                  test({ name: `${r.name.slice(0, 32)}, changed`, idea: review.strategy })
                }
              />
            </>
          ) : null}
        </Card>
      ) : null}
      {trades < needed ? (
        <StyledText>
          It can say something useful after {needed} finished trades. There are {count(trades)}.
        </StyledText>
      ) : (
        <Button
          secondary
          label={review ? 'Ask again' : 'Ask the coach'}
          busy={follow.busy}
          disabled={follow.busy}
          onPress={() =>
            void follow.send((origin, signal) => sendCoach(origin, { id: r.id }, signal))
          }
        />
      )}
    </Section>
  )
}
