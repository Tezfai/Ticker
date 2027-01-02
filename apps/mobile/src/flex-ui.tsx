import * as SecureStore from 'expo-secure-store'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import CircleCheck from 'lucide-react-native/icons/circle-check'
import Plus from 'lucide-react-native/icons/plus'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { sendDraft } from './agents'
import {
  AgentsPage,
  FollowPage,
  FollowRows,
  FollowStart,
  IdeaPage,
  useAgents,
  useFollow,
} from './agents-ui'
import { apiOrigin } from './api'
import { when } from './crypto'
import { usePreview } from './crypto-ui'
import {
  type Appraisal,
  blank,
  type Condition,
  change,
  type Draft,
  decodeFlex,
  describe,
  emptyFlex,
  exitOrder,
  exits,
  type FlexInfo,
  FlexRefused,
  type FlexStore,
  forget,
  type Idea,
  ideasWith,
  type Kind,
  keyOf,
  kinds,
  lastText,
  markers,
  missing,
  nearbyText,
  nextText,
  oftenText,
  outcome,
  parseInfo,
  pricePlot,
  reasonText,
  remember,
  say,
  sendFlex,
  sizes,
  startFor,
  step,
  type Tested,
  templates,
} from './flex'
import { ComparePage } from './flex-compare-ui'
import { FirstSteps, GuidePage } from './guide-ui'
import { PairChart } from './pair-chart'
import { capital, count, exact, holdTime, monthYear, pairOf, pct, usd, utcDay } from './quant'
import {
  Bars,
  Card,
  Checks,
  Choice,
  Facts,
  Fold,
  Money,
  Row,
  Section,
  Stepper,
  StyledText,
  Table,
} from './quant-parts'
import { recordKey, sessionStore } from './sessionStore'
import { Button, Checkmark, Field, Heading, Link, Notice, Screen, s, useColors } from './ui'

export type FlexPage =
  | { kind: 'flex' }
  | { kind: 'flex-build' }
  | { kind: 'flex-rule'; part: 'buy' | 'sell'; index: number | null }
  | { kind: 'flex-result'; from: 'list' | 'build' }
  | { kind: 'flex-guide'; from: 'lab' | 'flex' }
  | { kind: 'flex-agents' }
  | { kind: 'flex-idea'; trial: string }
  | { kind: 'flex-follow'; id: string }
  | { kind: 'flex-compare'; first?: string }

const store = sessionStore(SecureStore)

/** The strategy being edited, the test being run, and the tests kept on this phone. */
export function useFlex(userId: string, attempt: number, page?: FlexPage) {
  const enabled = !!page
  const key = recordKey('flex', userId)
  const info = usePreview('quant/flex', parseInfo, attempt, enabled)
  const agents = useAgents(attempt, page?.kind === 'flex-agents' || page?.kind === 'flex-idea')
  const follow = useFollow(
    attempt,
    page?.kind === 'flex' || page?.kind === 'flex-follow' || page?.kind === 'flex-result',
  )
  const [saved, setSaved] = useState<FlexStore | null>(null)
  const [draft, edit] = useState<Draft>(blank)
  const [test, setTest] = useState<{
    draft: Draft
    busy: boolean
    result?: Appraisal
    /** The test before this one, so a change can be compared with it. */
    last?: Tested
    error?: string
  }>()
  const [error, warn] = useState('')
  const latest = useRef(emptyFlex)
  const loading = useRef<Promise<void>>(Promise.resolve())
  const readable = useRef(false)
  const writes = useRef<Promise<unknown>>(Promise.resolve())
  const running = useRef<AbortController | null>(null)

  useEffect(() => {
    let active = true
    readable.current = false
    setSaved(null)
    loading.current = store
      .getItem(key)
      .then(decodeFlex)
      .then(
        (value) => {
          if (!active) return
          latest.current = value
          readable.current = true
          setSaved(value)
        },
        () => {
          if (!active) return
          latest.current = emptyFlex
          setSaved(emptyFlex)
          warn('Couldn’t load your saved tests. New ones won’t be kept until you restart the app.')
        },
      )
    return () => {
      active = false
      running.current?.abort()
    }
  }, [key])

  function save(next: FlexStore) {
    latest.current = next
    setSaved(next)
    // Writing now would replace the tests that could not be read.
    if (!readable.current) return
    writes.current = writes.current
      .then(() => store.setItem(key, JSON.stringify(next)))
      .then(
        () => warn(''),
        () => warn('Couldn’t save this test on your phone.'),
      )
  }

  async function run(next: Draft) {
    running.current?.abort()
    const mine = new AbortController()
    running.current = mine
    const timer = setTimeout(() => mine.abort(), 60000)
    setTest({ draft: next, busy: true })
    try {
      await loading.current
      const ideas = ideasWith(latest.current, next.idea)
      const last = latest.current.tests.find((t) => keyOf(t.idea) !== keyOf(next.idea))
      const result = await sendFlex(apiOrigin(), next.idea, ideas, mine.signal)
      if (running.current !== mine) return
      setTest({ draft: next, busy: false, result, last })
      save(remember(latest.current, next, result, Date.now()))
    } catch (e) {
      if (running.current !== mine) return
      const reason =
        e instanceof FlexRefused
          ? e.message
          : 'Couldn’t finish the test. Check that the Ticker API is running and your phone is on the same network.'
      setTest({ draft: next, busy: false, error: reason })
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    info,
    agents,
    follow,
    saved,
    draft,
    edit,
    test,
    run,
    error,
    remove: (x: Idea) => save(forget(latest.current, keyOf(x))),
  }
}
export type FlexHandle = ReturnType<typeof useFlex>
type Go = { back: () => void; open: (page: FlexPage) => void }

/** The way in from the Quant Lab tab. */
export function FlexCard({ flex, open }: { flex: FlexHandle; open: Go['open'] }) {
  const c = useColors()
  const last = flex.saved?.tests[0]
  return (
    <Card onPress={() => open({ kind: 'flex' })} hint="Opens the flex bot">
      <View style={s.row}>
        <StyledText as="title">Flex bot</StyledText>
        <ChevronRight size={17} color={c.muted} />
      </View>
      <StyledText>Build your own strategy and test it on real past prices.</StyledText>
      {last ? (
        <StyledText>
          Last test: {last.name}, {pct(last.netPct)}. Just holding made {pct(last.holdPct)}.
        </StyledText>
      ) : null}
    </Card>
  )
}

export function FlexScreen({
  page,
  flex,
  back,
  open,
  refresh,
}: { page: FlexPage; flex: FlexHandle; refresh: () => void } & Go) {
  function testNow(next: Draft) {
    flex.edit(next)
    void flex.run(next)
    open({ kind: 'flex-result', from: 'list' })
  }
  if (page.kind === 'flex-result')
    return <ResultPage flex={flex} from={page.from} back={back} open={open} />
  if (page.kind === 'flex-build') return <BuildPage flex={flex} back={back} open={open} />
  if (page.kind === 'flex-guide')
    return (
      <GuidePage back={back} start={page.from === 'lab' ? () => open({ kind: 'flex' }) : back} />
    )
  if (page.kind === 'flex-agents')
    return (
      <AgentsPage
        agents={flex.agents}
        ideas={flex.saved?.ideas ?? 0}
        back={back}
        open={open}
        refresh={refresh}
      />
    )
  if (page.kind === 'flex-idea')
    return <IdeaPage agents={flex.agents} trial={page.trial} back={back} test={testNow} />
  if (page.kind === 'flex-follow')
    return <FollowPage follow={flex.follow} id={page.id} back={back} test={testNow} />
  if (page.kind === 'flex-compare')
    return <ComparePage flex={flex} first={page.first} back={back} />
  if (page.kind === 'flex-rule')
    return <RulePage flex={flex} part={page.part} index={page.index} back={back} />
  return <HomePage flex={flex} back={back} open={open} refresh={refresh} />
}

function Line({
  title,
  text,
  onPress,
  hint,
}: {
  title: string
  text?: string
  onPress: () => void
  hint?: string
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        {
          borderTopWidth: 1,
          borderColor: c.line,
          paddingVertical: 12,
          minHeight: 50,
          opacity: pressed ? 0.65 : 1,
        },
      ]}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[s.label, { color: c.ink }]}>{title}</Text>
        {text ? <StyledText>{text}</StyledText> : null}
      </View>
      <ChevronRight size={17} color={c.muted} />
    </Pressable>
  )
}

function HomePage({ flex, back, open, refresh }: { flex: FlexHandle; refresh: () => void } & Go) {
  const c = useColors()
  const { info, saved, edit } = flex
  const { data, note, loading } = info
  function begin({ name, idea, written }: Draft) {
    edit({ name, idea, written })
    open({ kind: 'flex-build' })
  }
  const starts = data ? (
    <Section
      title="Start with"
      note="Well-known ideas you can change. They are examples, not recommendations."
    >
      <View>
        {templates(data.coins.map((k) => k.coin)).map((t) => (
          <Line
            key={t.name}
            title={t.name}
            text={t.note}
            hint="Opens it in the editor"
            onPress={() => begin(t)}
          />
        ))}
      </View>
      <Button
        secondary
        label="Start from scratch"
        icon={<Plus size={18} color={c.ink} />}
        onPress={() => begin(blank)}
      />
    </Section>
  ) : null
  const tests = saved?.tests.length ? (
    <Section
      title="Your tests"
      note={`Kept on this phone. You have tried ${count(saved.ideas)} ${saved.ideas === 1 ? 'idea' : 'ideas'}, and each one raises the bar for luck.`}
    >
      <View>
        {saved.tests.map((t) => (
          <Pressable
            key={keyOf(t.idea)}
            accessibilityRole="button"
            accessibilityHint="Opens the result"
            onPress={() => {
              edit({ name: t.name, idea: t.idea })
              void flex.run({ name: t.name, idea: t.idea })
              open({ kind: 'flex-result', from: 'list' })
            }}
            style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
          >
            <Row
              title={t.name}
              side={pct(t.netPct)}
              tone={t.netPct}
              lines={[
                describe(t.idea),
                `Just holding ${pct(t.holdPct)} · ${t.checks ? `${t.passed} of ${t.checks} checks` : 'never bought'} · ${when(new Date(t.at).toISOString())}`,
              ]}
            />
          </Pressable>
        ))}
      </View>
      {saved.tests.length > 1 ? (
        <Button
          secondary
          label="Compare two tests"
          onPress={() => open({ kind: 'flex-compare' })}
        />
      ) : null}
    </Section>
  ) : null
  return (
    <Screen back={back} onRefresh={refresh} refreshing={loading}>
      <Heading
        title="Flex bot"
        note="Build your own strategy and see how it would have done on real past prices. It uses pretend money and can’t place an order."
      />
      {flex.error ? <Notice message={flex.error} /> : null}
      {note ? <Notice message={note} /> : null}
      {data === undefined && loading ? <ActivityIndicator color={c.accent} /> : null}
      {data === undefined && !loading ? (
        <>
          <StyledText>
            It works while the Ticker API is running on your computer and your phone is on the same
            network.
          </StyledText>
          <Button secondary label="Try again" onPress={refresh} />
        </>
      ) : null}
      {data === null ? (
        <StyledText>
          There are no past prices to test on yet. On the computer that runs Ticker, use “npm run
          quant -- sync” to download them.
        </StyledText>
      ) : null}
      {data && saved && flex.follow.view ? (
        <FirstSteps
          tested={saved.tests.length > 0}
          ideas={saved.ideas}
          followed={flex.follow.view.runs.length > 0}
          typed={data.ai}
          more={() => open({ kind: 'flex-guide', from: 'flex' })}
        />
      ) : null}
      {data?.ai ? <Describe write={begin} /> : null}
      <FollowRows follow={flex.follow} open={open} />
      {tests}
      {starts}
      {data?.ai ? <AgentsCard open={open} /> : null}
      {data ? <Method info={data} /> : null}
    </Screen>
  )
}

/** The way in to the research agents. */
export function AgentsCard({ open }: { open: Go['open'] }) {
  const c = useColors()
  return (
    <Card onPress={() => open({ kind: 'flex-agents' })} hint="Opens the research agents">
      <View style={s.row}>
        <StyledText as="title">Research agents</StyledText>
        <ChevronRight size={17} color={c.muted} />
      </View>
      <StyledText>
        A researcher suggests ideas, code tests them on past prices, and a skeptic argues back.
      </StyledText>
    </Card>
  )
}

const examples = [
  'Buy Solana after it falls 6% in a day, sell after 3 days',
  'Hold Ethereum only while it’s above its 100-day average',
]

/** Type an idea in everyday words and get rules to check and test. */
function Describe({ write }: { write: (draft: Draft) => void }) {
  const [words, setWords] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const mine = useRef<AbortController | null>(null)
  useEffect(() => () => mine.current?.abort(), [])
  async function send() {
    const controller = new AbortController()
    mine.current = controller
    const timer = setTimeout(() => controller.abort(), 95000)
    setBusy(true)
    warn('')
    try {
      const made = await sendDraft(apiOrigin(), { text: words.trim() }, controller.signal)
      if (mine.current !== controller) return
      const { name, strategy, assumed, left } = made
      write({ name, idea: strategy, written: { assumed, left } })
    } catch (e) {
      warn(e instanceof FlexRefused ? e.message : 'Couldn’t reach the Ticker API. Try again.')
    } finally {
      clearTimeout(timer)
      setBusy(false)
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <Field
        label="Describe your idea"
        placeholder="Buy Bitcoin when it drops 5% in a day, sell when I’m up 10%"
        value={words}
        onChangeText={setWords}
        multiline
        maxLength={500}
        autoCapitalize="sentences"
        autoCorrect
      />
      {error ? <Notice message={error} /> : null}
      <Button
        label="Turn it into rules"
        busy={busy}
        disabled={busy || words.trim().length < 8}
        onPress={() => void send()}
      />
      <StyledText>AI writes the rules. You check them before anything is tested.</StyledText>
      {words ? null : (
        <View style={{ gap: 8 }}>
          <StyledText>Or start from one of these:</StyledText>
          {examples.map((text) => (
            <Line
              key={text}
              title={text}
              hint="Puts this example in the box"
              onPress={() => setWords(text)}
            />
          ))}
        </View>
      )}
    </View>
  )
}

function Method({ info }: { info: FlexInfo }) {
  const gone = info.coins.filter((k) => k.until)
  return (
    <Fold
      title="How it tests"
      note={`${info.coins.length} coins, ${monthYear(info.from)} to ${monthYear(info.to)}`}
    >
      <View style={{ gap: 10 }}>
        <StyledText>
          It replays hourly prices of Kraken’s perpetual futures, starting with a pretend{' '}
          {usd(info.start)}. A trade fills about ten minutes after its signal, at the price an order
          of $1,000 would have got.
        </StyledText>
        <StyledText>
          It buys at the moment your rules turn true, then waits for them to turn true again. It
          never buys with more than it has, and never bets on a fall.
        </StyledText>
        <StyledText>
          Every trade pays Kraken’s {info.feePct.toFixed(2)}% fee, the gap between buying and
          selling prices, and funding. Fee and gap together never count for less than{' '}
          {info.floorPct.toFixed(2)}% each way.
        </StyledText>
        {gone.length ? (
          <StyledText>
            Kraken removed{' '}
            {gone.map((k) => `${k.name} in ${monthYear(k.until ?? 0)}`).join(' and ')}. Leaving such
            coins out would make the past look better than it was.
          </StyledText>
        ) : null}
        <StyledText>
          Prices after {utcDay(info.to)} stay sealed. They are kept for one fair final test of the
          Lab’s own strategies.
        </StyledText>
      </View>
    </Fold>
  )
}

/** Small buttons that can each be on or off. */
function Chips({
  items,
  selected,
  toggle,
  single = false,
  columns = 5,
}: {
  items: string[]
  selected: string[]
  toggle: (item: string) => void
  /** Only one can be on, like a set of tabs. */
  single?: boolean
  columns?: number
}) {
  const c = useColors()
  return (
    <View
      accessibilityRole={single ? 'radiogroup' : undefined}
      style={{ flexDirection: 'row', flexWrap: 'wrap', margin: -4 }}
    >
      {items.map((item) => {
        const on = selected.includes(item)
        return (
          <View key={item} style={{ width: `${100 / columns}%`, padding: 4 }}>
            <Pressable
              accessibilityRole={single ? 'radio' : 'checkbox'}
              accessibilityState={{ checked: on }}
              onPress={() => toggle(item)}
              style={({ pressed }) => ({
                height: 44,
                borderRadius: 12,
                borderWidth: on ? 1.5 : 1,
                borderColor: on ? c.accent : c.line,
                backgroundColor: c.panel,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[s.label, { color: on ? c.ink : c.muted }]}
              >
                {item}
              </Text>
            </Pressable>
          </View>
        )
      })}
    </View>
  )
}

const every = [
  { key: 1, label: 'Hourly' },
  { key: 4, label: '4 hours' },
  { key: 24, label: 'Daily' },
] as const

function BuildPage({ flex, back, open }: { flex: FlexHandle } & Go) {
  const c = useColors()
  const { draft, edit } = flex
  const x = draft.idea
  const info = flex.info.data
  const set = (part: Partial<Idea>) => edit({ ...draft, idea: { ...x, ...part } })
  const all = info?.coins.map((k) => k.coin) ?? x.coins
  const gone = info?.coins.filter((k) => k.until && x.coins.includes(k.coin)) ?? []
  const todo = missing(x)
  const years = info
    ? Array.from(
        { length: new Date(info.to * 1000).getUTCFullYear() - 2022 },
        (_, i) => 2023 + i,
      ).filter((y) => y >= new Date(info.from * 1000).getUTCFullYear())
    : []
  const smaller = step(sizes, x.sizePct, -1)
  const bigger = step(sizes, x.sizePct, 1)
  return (
    <Screen
      back={back}
      action={
        <>
          {todo ? <StyledText>{todo}</StyledText> : null}
          <Button
            label="Test it on past prices"
            disabled={!!todo}
            onPress={() => {
              void flex.run({ ...draft, name: draft.name.trim() || blank.name })
              open({ kind: 'flex-result', from: 'build' })
            }}
          />
        </>
      }
    >
      <Heading title={draft.name.trim() || blank.name} note={describe(x)} />
      {draft.written ? (
        <Card>
          <StyledText as="body">Is this what you meant? Change anything that isn’t.</StyledText>
          {draft.written.left.length ? (
            <StyledText>
              Check these parts, because the rules may not cover them:{' '}
              {draft.written.left.join('. ')}.
            </StyledText>
          ) : null}
          {draft.written.assumed.length ? (
            <StyledText>Filled in for you: {draft.written.assumed.join('. ')}.</StyledText>
          ) : null}
        </Card>
      ) : null}
      <Section title="Coins">
        <Chips
          items={all}
          selected={x.coins}
          toggle={(coin) =>
            set({
              coins: all.filter((k) => (k === coin ? !x.coins.includes(k) : x.coins.includes(k))),
            })
          }
        />
        {gone.length ? (
          <StyledText>
            {gone
              .map((k, i) => `${k.coin}${i ? '' : ' left Kraken'} in ${monthYear(k.until ?? 0)}`)
              .join(' and ')}
            {gone.length > 1 ? '. Their trades end there.' : ', so its trades end there.'}
          </StyledText>
        ) : null}
        <View style={{ alignItems: 'flex-start' }}>
          <Link
            label={x.coins.length === all.length ? 'Clear all' : `Choose all ${all.length}`}
            onPress={() => set({ coins: x.coins.length === all.length ? [] : all })}
          />
        </View>
      </Section>
      <Section
        title="Buy when"
        note={
          x.buy.length
            ? `It buys when ${x.buy.length > 1 ? 'these turn' : 'this turns'} true, then waits for ${x.buy.length > 1 ? 'them' : 'it'} to turn true again.`
            : undefined
        }
      >
        <Rules part="buy" x={x} open={open} />
        {x.buy.length > 1 ? (
          <View accessibilityRole="radiogroup">
            <Choice
              options={[
                { key: 'all', label: 'All of these' },
                { key: 'any', label: 'Any of these' },
              ]}
              value={x.buyAll ? 'all' : 'any'}
              onChange={(key) => set({ buyAll: key === 'all' })}
            />
          </View>
        ) : null}
      </Section>
      <Section title="Sell when" note="Whichever comes first.">
        <Rules part="sell" x={x} open={open} />
        <View>
          {exitOrder.map((key) => {
            const { name, start, steps, show } = exits[key]
            const value = x[key]
            const [down, up] = value ? [step(steps, value, -1), step(steps, value, 1)] : []
            return (
              <View
                key={key}
                style={{ borderTopWidth: 1, borderColor: c.line, paddingBottom: value ? 12 : 0 }}
              >
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: value !== null }}
                  onPress={() => set({ [key]: value === null ? start : null })}
                  style={({ pressed }) => [s.row, { minHeight: 50, opacity: pressed ? 0.65 : 1 }]}
                >
                  <Text style={[s.label, { flex: 1, color: c.ink }]}>{name}</Text>
                  <Checkmark selected={value !== null} />
                </Pressable>
                {value ? (
                  <Stepper
                    label={name}
                    quiet
                    text={show(value)}
                    down={down ? () => set({ [key]: down }) : undefined}
                    up={up ? () => set({ [key]: up }) : undefined}
                  />
                ) : null}
              </View>
            )
          })}
        </View>
      </Section>
      <Section title="Money and timing">
        <Stepper
          label={`Each trade, up to ${Math.floor(100 / x.sizePct)} at once`}
          text={`${x.sizePct}% of the account`}
          down={smaller ? () => set({ sizePct: smaller }) : undefined}
          up={bigger ? () => set({ sizePct: bigger }) : undefined}
        />
        <View style={{ gap: 8 }} accessibilityRole="radiogroup">
          <StyledText>How often it checks your rules</StyledText>
          <Choice options={every} value={x.every} onChange={(key) => set({ every: key })} />
        </View>
        {years.length ? (
          <View style={{ gap: 8 }} accessibilityRole="radiogroup">
            <StyledText>Past prices to use</StyledText>
            <Choice
              options={[{ key: 0, label: 'All' }, ...years.map((y) => ({ key: y, label: `${y}` }))]}
              value={x.year ?? 0}
              onChange={(key) => set({ year: key || null })}
            />
          </View>
        ) : null}
      </Section>
      <Field
        label="Name"
        value={draft.name}
        maxLength={40}
        autoCapitalize="sentences"
        returnKeyType="done"
        onChangeText={(name) => edit({ ...draft, name })}
      />
    </Screen>
  )
}

function Rules({ part, x, open }: { part: 'buy' | 'sell'; x: Idea; open: Go['open'] }) {
  const c = useColors()
  const word = part === 'sell' || !x.buyAll ? 'or' : 'and'
  return (
    <View>
      {x[part].map((rule, index) => (
        <Line
          // biome-ignore lint/suspicious/noArrayIndexKey: two rules can be identical
          key={index}
          title={index ? `${word} ${say(rule)}` : capital(say(rule))}
          hint="Opens the rule"
          onPress={() => open({ kind: 'flex-rule', part, index })}
        />
      ))}
      {x[part].length < 4 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={part === 'buy' ? 'Add a buying rule' : 'Add a selling rule'}
          onPress={() => open({ kind: 'flex-rule', part, index: null })}
          style={({ pressed }) => [
            s.row,
            { borderTopWidth: 1, borderColor: c.line, minHeight: 50, opacity: pressed ? 0.65 : 1 },
          ]}
        >
          <Plus size={18} color={c.accent} />
          <Text style={[s.label, { color: c.accent }]}>
            {x[part].length ? 'Add another rule' : 'Add a rule'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function RulePage({
  flex,
  part,
  index,
  back,
}: {
  flex: FlexHandle
  part: 'buy' | 'sell'
  index: number | null
  back: () => void
}) {
  const { draft, edit } = flex
  const existing = index === null ? undefined : draft.idea[part][index]
  const [rule, set] = useState<Condition | undefined>(existing)
  const save = (list: Condition[]) => {
    edit({ ...draft, idea: { ...draft.idea, [part]: list } })
    back()
  }
  const list = draft.idea[part]
  if (!rule)
    return (
      <Screen back={back}>
        <Heading title={part === 'buy' ? 'Add a buying rule' : 'Add a selling rule'} />
        <View>
          {(Object.keys(kinds) as Kind[]).map((kind) => (
            <Line
              key={kind}
              title={kinds[kind].name}
              text={kinds[kind].about}
              onPress={() => set(startFor(kind, part))}
            />
          ))}
        </View>
      </Screen>
    )
  const { name, about, controls } = kinds[rule.kind]
  const values = rule as unknown as Record<string, string | number>
  return (
    <Screen
      back={existing ? back : () => set(undefined)}
      action={
        <Button
          label={existing ? 'Save rule' : 'Add rule'}
          onPress={() =>
            save(existing ? list.map((r, i) => (i === index ? rule : r)) : [...list, rule])
          }
        />
      }
    >
      <Heading title={name} note={about} />
      <Card>
        <StyledText>{part === 'buy' ? 'Buy when' : 'Sell when'}</StyledText>
        <StyledText as="headline">{say(rule)}</StyledText>
      </Card>
      <View style={{ gap: 20 }}>
        {controls.map((control) => {
          const value = values[control.field]
          const put = (next: string | number) => set(change(rule, control.field, next))
          if ('options' in control)
            return (
              <View key={control.field} style={{ gap: 8 }} accessibilityRole="radiogroup">
                <StyledText>{control.label}</StyledText>
                {control.options.length > 3 ? (
                  <Chips
                    single
                    columns={4}
                    items={control.options.map((o) => o.label)}
                    selected={control.options.flatMap((o) => (o.key === value ? [o.label] : []))}
                    toggle={(label) =>
                      put(control.options.find((o) => o.label === label)?.key ?? value)
                    }
                  />
                ) : (
                  <Choice options={control.options} value={value} onChange={put} />
                )}
              </View>
            )
          const [down, up] = [-1, 1].map((by) => step(control.steps, Number(value), by as 1 | -1))
          return (
            <Stepper
              key={control.field}
              label={control.label}
              text={control.show(Number(value))}
              down={down === undefined ? undefined : () => put(down)}
              up={up === undefined ? undefined : () => put(up)}
            />
          )
        })}
      </View>
      {existing ? (
        <Link label="Remove this rule" onPress={() => save(list.filter((_, i) => i !== index))} />
      ) : null}
    </Screen>
  )
}

function ResultPage({ flex, from, back, open }: { flex: FlexHandle; from: 'list' | 'build' } & Go) {
  const c = useColors()
  const { test } = flex
  function rework() {
    back()
    if (from === 'list') open({ kind: 'flex-build' })
  }
  if (!test) return <Screen back={back}>{null}</Screen>
  const { draft, busy, result, error } = test
  return (
    <Screen
      back={back}
      action={
        busy ? null : (
          <>
            {error ? <Button label="Try again" onPress={() => void flex.run(draft)} /> : null}
            <Button secondary={!!error} label="Change it and test again" onPress={rework} />
          </>
        )
      }
    >
      <Heading title={draft.name} note={describe(draft.idea)} />
      {flex.error ? <Notice message={flex.error} /> : null}
      {error ? <Notice message={error} /> : null}
      {busy ? (
        <View style={{ gap: 14, paddingVertical: 28, alignItems: 'center' }}>
          <ActivityIndicator color={c.accent} />
          <Text style={[s.small, { color: c.muted, textAlign: 'center' }]}>
            Replaying the prices, then checking whether the result could be luck.
          </Text>
        </View>
      ) : null}
      {result ? (
        <Result
          key={keyOf(draft.idea)}
          r={result}
          x={draft.idea}
          last={from === 'build' ? test.last : undefined}
        />
      ) : null}
      {result?.checks.length ? (
        <FollowStart
          follow={flex.follow}
          draft={draft}
          ideas={flex.saved?.ideas ?? 1}
          failed={result.checks.filter((k) => !k.passed).length}
          pace={{ trades: result.result.trades, days: result.days }}
          open={open}
        />
      ) : null}
      {result && (flex.saved?.tests.length ?? 0) > 1 ? (
        <Link
          label="Compare with another test"
          onPress={() => open({ kind: 'flex-compare', first: keyOf(draft.idea) })}
        />
      ) : null}
      {result ? (
        <Link
          label="Remove from your tests"
          onPress={() => {
            flex.remove(draft.idea)
            back()
          }}
        />
      ) : null}
    </Screen>
  )
}

const names: [string, string] = ['Your strategy', 'Just holding']

function Result({ r, x, last }: { r: Appraisal; x: Idea; last?: Tested }) {
  const c = useColors()
  const { result, hold, luck, nearby } = r
  const said = outcome(r, x)
  const pair = useMemo(() => pairOf(r.curve, r.start), [r.curve, r.start])
  const passed = r.checks.filter((k) => k.passed).length
  const traded = r.checks.length > 0
  const total = (result.netPct / 100) * r.start
  const worked = nearby.filter((n) => n.netPct > 0).length
  const others = [
    { label: 'As tested', netPct: result.netPct },
    { label: 'Costs doubled', netPct: r.stress.doubled },
    { label: 'Acting an hour later', netPct: r.stress.later },
    ...(r.withoutBest
      ? [
          {
            label: `Without its best trade, ${r.withoutBest.coin} in ${monthYear(r.withoutBest.openedAt)}`,
            netPct: r.withoutBest.netPct,
          },
        ]
      : []),
    ...nearby.map((n) => ({ label: nearbyText(x, n), netPct: n.netPct })),
  ]
  return (
    <>
      <Card>
        {traded ? (
          <View style={[s.row, { gap: 6 }]}>
            {passed === r.checks.length ? <CircleCheck size={16} color={c.accent} /> : null}
            <StyledText>
              {passed} of {r.checks.length} checks passed
            </StyledText>
          </View>
        ) : null}
        <StyledText as="headline">{said.title}</StyledText>
        <StyledText as="body">{said.text}</StyledText>
        {last && traded ? <StyledText>{lastText(r, last)}</StyledText> : null}
        <StyledText>{nextText(r)}</StyledText>
      </Card>
      {traded ? (
        <>
          <Card>
            <PairChart
              pair={pair}
              names={names}
              label="Your strategy compared with just holding"
              at={(i) => utcDay(r.curve[i][0])}
              rest={[monthYear(r.from), monthYear(r.to - 1)]}
              format={(n) => pct(n)}
            />
            <StyledText>
              Both start with a pretend {usd(r.start)}. Just holding buys the same coins in equal
              parts on the first day, never sells and pays no costs.
            </StyledText>
          </Card>
          <Facts
            items={[
              {
                label: 'Worst fall',
                value: pct(-result.worstFallPct),
                sub: `holding ${pct(-hold.worstFallPct)}`,
              },
              {
                label: 'Trades',
                value: count(result.trades),
                sub: result.stillOpen
                  ? `and ${result.stillOpen} still open`
                  : `${((result.trades / r.days) * 30).toFixed(1)} a month`,
              },
              {
                label: 'Winners',
                value: result.winPct === null ? '—' : `${Math.round(result.winPct)}%`,
                sub: 'of trades',
              },
              {
                label: 'Average trade',
                value: result.averagePct === null ? '—' : pct(result.averagePct, 2),
                tone: result.averagePct ?? undefined,
                sub: 'after costs',
              },
              {
                label: 'Typical hold',
                value: result.medianHoldHours === null ? '—' : holdTime(result.medianHoldHours),
              },
              {
                label: 'Money in use',
                value: `${Math.round(result.investedPct)}%`,
                sub: 'on average',
              },
            ]}
          />
          <Section
            title="Checks"
            note={`A real edge should pass all ${r.checks.length}. Most ideas don’t.`}
          >
            <Checks items={r.checks} />
          </Section>
          {luck ? <Luck luck={luck} /> : null}
          {r.order ? <Order order={r.order} own={result.worstFallPct} /> : null}
          <Trades r={r} x={x} />
        </>
      ) : null}
      <View style={{ gap: 14 }}>
        {traded ? (
          <>
            <Fold
              title="If one thing were different"
              note={
                nearby.length
                  ? `${worked} of ${nearby.length} nearby settings made money`
                  : 'Higher costs and slower trades'
              }
            >
              <Table
                head={['', 'Result']}
                width={82}
                rows={others.flatMap(({ label, netPct }) =>
                  netPct === null ? [] : [{ label, cells: [{ text: pct(netPct), tone: netPct }] }],
                )}
              />
            </Fold>
            {r.years.length > 1 ? (
              <Fold
                title="By year"
                note={`${r.years.filter((y) => y.netPct > 0).length} of ${r.years.length} made money`}
              >
                <Table
                  head={['', 'Yours', 'Holding', 'Trades']}
                  rows={r.years.map((y) => ({
                    label: String(y.year),
                    cells: [
                      { text: pct(y.netPct), tone: y.netPct },
                      { text: pct(y.holdPct), tone: y.holdPct },
                      { text: count(y.trades) },
                    ],
                  }))}
                />
              </Fold>
            ) : null}
            {r.coins.length > 1 ? <ByCoin coins={r.coins} /> : null}
            <Fold
              title="Where the money went"
              note={`${usd(result.dollars.move, { signed: true })} from prices, ${usd(total, { signed: true })} after costs`}
            >
              <Money
                cents
                rows={[
                  ['Price moves', result.dollars.move],
                  ['Gap between buying and selling', result.dollars.spread],
                  ['Exchange fees', result.dollars.fees],
                  ['Extra slippage allowance', result.dollars.floor],
                  ['Funding', result.dollars.funding],
                  ...(result.stillOpen
                    ? ([[`${result.stillOpen} still open`, total - result.dollars.net]] as [
                        string,
                        number,
                      ][])
                    : []),
                  ['Result', total],
                ]}
              />
              <StyledText>
                Funding is what a futures position pays to stay open. A coin bought outright doesn’t
                pay it, so just holding has none.
              </StyledText>
            </Fold>
          </>
        ) : null}
        <Truth r={r} x={x} />
      </View>
      <StyledText>
        Past results don’t predict future ones, and none of this is investment advice.
      </StyledText>
    </>
  )
}

function ByCoin({ coins }: { coins: Appraisal['coins'] }) {
  const sorted = [...coins].sort((a, b) => b.net - a.net)
  const [best, worst] = [sorted[0], sorted[sorted.length - 1]]
  return (
    <Fold
      title="By coin"
      note={`Best ${best.coin} ${usd(best.net, { signed: true })}, worst ${worst.coin} ${usd(worst.net, { signed: true })}`}
    >
      <Bars
        rows={sorted.map((k) => ({
          label: k.coin,
          value: k.net,
          text: usd(k.net, { signed: true }),
        }))}
      />
    </Fold>
  )
}

/** How often each rule was true. It explains a strategy that trades too much or never. */
function Truth({ r, x }: { r: Appraisal; x: Idea }) {
  const { money, small, price } = r.skipped
  const rows = [
    ...x.buy.map((rule, i) => ({ part: 'Buy', rule, share: r.truth.buy[i] })),
    ...x.sell.map((rule, i) => ({ part: 'Sell', rule, share: r.truth.sell[i] })),
  ]
  const missed = [
    money ? `${count(money)} because the money was already in other trades` : '',
    small ? `${count(small)} because the trade was too small` : '',
    price ? `${count(price)} because there was no price` : '',
  ].filter(Boolean)
  return (
    <Fold
      title="Your rules"
      note={
        x.buy.length > 1
          ? `${x.buyAll ? 'All' : 'Any'} buying rules: ${oftenText(r.truth.all).toLowerCase()}`
          : oftenText(r.truth.all)
      }
    >
      <View>
        {rows.map(({ part, rule, share }) => (
          <Row
            key={`${part} ${say(rule)}`}
            title={`${part} when ${say(rule)}`}
            lines={[oftenText(share)]}
          />
        ))}
      </View>
      {missed.length ? (
        <StyledText>Buy signals it skipped: {missed.join(', and ')}.</StyledText>
      ) : null}
    </Fold>
  )
}

function Luck({ luck }: { luck: NonNullable<Appraisal['luck']> }) {
  const c = useColors()
  const { versions, beat, own, typical, low, high, counts } = luck
  const top = Math.max(...counts)
  const place = ((own - low) / (high - low || 1)) * 100
  const better = Math.floor(beat * versions)
  return (
    <Section title="Could it be luck?">
      <Card>
        <StyledText as="body">
          The same trades were moved to {count(versions)} random dates. Yours did better than{' '}
          {count(better)} of them.
        </StyledText>
        <View
          accessible
          accessibilityLabel={`Nearly all random versions ended between ${pct(low)} and ${pct(high)}. A typical one made ${pct(typical)} and yours ${pct(own)}.`}
        >
          <View style={{ height: 20 }}>
            <Text
              style={{
                position: 'absolute',
                width: 60,
                fontSize: 13,
                fontWeight: '600',
                color: c.accent,
                // Keep the word inside the card when the result is at either end.
                ...(place < 12
                  ? { left: 0, textAlign: 'left' }
                  : place > 88
                    ? { right: 0, textAlign: 'right' }
                    : { left: `${place}%`, marginLeft: -30, textAlign: 'center' }),
              }}
            >
              Yours
            </Text>
          </View>
          <View style={{ height: 84, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
            {counts.map((n, i) => (
              <View
                // biome-ignore lint/suspicious/noArrayIndexKey: a bar is its position
                key={i}
                style={{
                  flex: 1,
                  height: `${(n / top) * 100}%`,
                  minHeight: n ? 2 : 0,
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: c.muted,
                  opacity: 0.55,
                }}
              />
            ))}
            <View
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${Math.min(99.4, place)}%`,
                width: 2.5,
                borderRadius: 1.5,
                backgroundColor: c.accent,
              }}
            />
          </View>
          <View
            style={[
              s.row,
              {
                justifyContent: 'space-between',
                borderTopWidth: 1,
                borderColor: c.line,
                paddingTop: 6,
              },
            ]}
          >
            <StyledText>{pct(low)}</StyledText>
            <StyledText>typical {pct(typical)}</StyledText>
            <StyledText>{pct(high)}</StyledText>
          </View>
        </View>
        <StyledText>
          Each version holds the same coins, in the same amounts, for just as long. If random dates
          do as well, the timing added nothing.
        </StyledText>
      </Card>
    </Section>
  )
}

/** The end result is the same in any order. How far it fell on the way is partly luck. */
function Order({ order, own }: { order: NonNullable<Appraisal['order']>; own: number }) {
  const { versions, worse, typicalPct, roughPct } = order
  return (
    <Section title="How rough could it get?">
      <Card>
        <StyledText as="body">
          The weeks of your test were put in {count(versions)} random orders. {count(worse)} of them
          fell further than yours.
        </StyledText>
        <Table
          head={['', 'Worst fall']}
          width={82}
          rows={[
            { label: 'Your test', cells: [{ text: pct(-own) }] },
            { label: 'A typical order', cells: [{ text: pct(-typicalPct) }] },
            { label: '1 in 20 fell more than', cells: [{ text: pct(-roughPct) }] },
          ]}
        />
        <StyledText>
          The end result is the same in any order. Only the worst fall changes. Bad weeks can also
          cluster, so a real fall can be deeper than all of these.
        </StyledText>
      </Card>
    </Section>
  )
}

const chartHeight = 180

/** Buys point up from below the price and sales point down from above it. */
function Marks({
  spots,
  up,
  busy = false,
}: {
  spots: [number, number][]
  up: boolean
  /** Full-size marks would bury the price line of a strategy that trades a lot. */
  busy?: boolean
}) {
  const c = useColors()
  return (
    <Path
      d={markers(spots, up, busy ? 3.2 : 4.5)}
      fill={up ? c.accent : c.ink}
      stroke={c.panel}
      strokeWidth={busy ? 0 : 1}
    />
  )
}

/** One coin's price with every purchase and sale on it, then the trades in words. */
function Trades({ r, x }: { r: Appraisal; x: Idea }) {
  const c = useColors()
  const traded = useMemo(
    () =>
      r.coins
        .map((k) => ({
          ...k,
          closed: r.trades.filter((t) => t.coin === k.coin),
          open: r.open.filter((t) => t.coin === k.coin),
        }))
        .filter((k) => k.closed.length || k.open.length)
        .sort((a, b) => b.trades - a.trades),
    [r],
  )
  const [picked, pick] = useState<string>()
  const [shown, show] = useState(5)
  const [width, measure] = useState(300)
  const k = traded.find((t) => t.coin === picked) ?? traded[0]
  const plot = useMemo(() => {
    if (!k) return
    const bought = [...k.closed, ...k.open].map((t) => [t.openedAt, t.entry])
    const sold = k.closed.map((t) => [t.closedAt, t.exit])
    const prices = [...bought, ...sold].map(([, price]) => price)
    const { x, y, ...rest } = pricePlot(k.prices, width, chartHeight, prices)
    const place = ([at, price]: number[]): [number, number] => [x((at - r.from) / 86400), y(price)]
    return { ...rest, bought: bought.map(place), sold: sold.map(place) }
  }, [k, width, r.from])
  if (!k || !plot) return null
  const busy = plot.bought.length > 30
  const listed = r.trades.length
  const line = (
    <Path
      key="line"
      d={plot.path}
      stroke={c.muted}
      strokeWidth={1.5}
      strokeLinejoin="round"
      fill="none"
    />
  )
  const marks = [
    <Marks key="bought" spots={plot.bought} up busy={busy} />,
    <Marks key="sold" spots={plot.sold} up={false} busy={busy} />,
  ]
  return (
    <Section
      title="Trades"
      note={
        listed < r.result.trades
          ? `The latest ${count(listed)} of ${count(r.result.trades)}`
          : undefined
      }
    >
      {traded.length > 1 ? (
        <Chips
          single
          items={traded.map((t) => t.coin)}
          selected={[k.coin]}
          toggle={(coin) => {
            pick(coin)
            show(5)
          }}
        />
      ) : null}
      <Card>
        <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <Text style={[s.label, { color: c.ink }]}>{k.name}</Text>
          <View style={[s.row, { gap: 14 }]}>
            {[true, false].map((up) => (
              <View key={String(up)} style={[s.row, { gap: 5 }]}>
                <Svg width={11} height={10}>
                  <Marks spots={[[5.5, up ? -1 : 11]]} up={up} />
                </Svg>
                <StyledText>{up ? 'Bought' : 'Sold'}</StyledText>
              </View>
            ))}
          </View>
        </View>
        <View
          accessible
          accessibilityLabel={`${k.name} price with ${plot.bought.length} purchases and ${plot.sold.length} sales marked. Lowest ${exact(plot.low)}, highest ${exact(plot.high)}.`}
          onLayout={(e) => measure(Math.max(32, Math.round(e.nativeEvent.layout.width)))}
          style={{ height: chartHeight }}
        >
          <Svg width="100%" height={chartHeight}>
            {busy ? [...marks, line] : [line, ...marks]}
          </Svg>
        </View>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <StyledText>{monthYear(r.from)}</StyledText>
          <StyledText>
            {exact(plot.low)} to {exact(plot.high)}
          </StyledText>
          <StyledText>{monthYear(r.to - 1)}</StyledText>
        </View>
      </Card>
      <View>
        {k.open.map((t) => (
          <Row
            key={t.openedAt}
            title={utcDay(t.openedAt)}
            side={pct(t.netPct, 2)}
            tone={t.netPct}
            lines={[`Bought at ${exact(t.entry)}. Still open at ${exact(t.price)}.`]}
          />
        ))}
        {k.closed.slice(0, shown).map((t) => (
          <Row
            key={t.openedAt}
            title={utcDay(t.openedAt)}
            side={pct(t.netPct, 2)}
            tone={t.netPct}
            lines={[
              `Bought at ${exact(t.entry)}, sold at ${exact(t.exit)} after ${holdTime((t.closedAt - t.openedAt) / 3600)}.`,
              reasonText(x, t.reason),
            ]}
          />
        ))}
      </View>
      {k.closed.length > shown ? (
        <Link label="Show more trades" onPress={() => show(shown + 20)} />
      ) : null}
    </Section>
  )
}
