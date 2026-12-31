import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { apiOrigin } from './api'
import {
  type Appraisal,
  describe,
  differences,
  FlexRefused,
  keyOf,
  samePeriod,
  sendFlex,
  type Tested,
  versus,
} from './flex'
import type { FlexHandle } from './flex-ui'
import { PairChart } from './pair-chart'
import { count, monthYear, pct, usd, utcDay } from './quant'
import { Card, type Cell, Fold, Row, Section, StyledText, Table } from './quant-parts'
import { Button, Checkmark, Heading, Notice, Screen, s, useColors } from './ui'

type Side = { test: Tested; r: Appraisal }

/** Pick two saved tests, run both again and read them next to each other. */
export function ComparePage({
  flex,
  first,
  back,
}: {
  flex: FlexHandle
  /** The test this page was opened from, already picked. */
  first?: string
  back: () => void
}) {
  const c = useColors()
  const tests = flex.saved?.tests ?? []
  const [picked, pick] = useState<string[]>(first ? [first] : [])
  const [sides, show] = useState<[Side, Side]>()
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])
  const chosen = picked.flatMap((key) => tests.find((t) => keyOf(t.idea) === key) ?? [])

  async function run([a, b]: Tested[]) {
    const mine = new AbortController()
    running.current = mine
    const timer = setTimeout(() => mine.abort(), 90000)
    setBusy(true)
    warn('')
    try {
      const ideas = Math.max(1, flex.saved?.ideas ?? 1)
      const [one, two] = await Promise.all(
        [a, b].map((t) => sendFlex(apiOrigin(), t.idea, ideas, mine.signal)),
      )
      if (running.current !== mine) return
      show([
        { test: a, r: one },
        { test: b, r: two },
      ])
    } catch (e) {
      if (running.current !== mine) return
      warn(
        e instanceof FlexRefused
          ? e.message
          : 'Couldn’t finish both tests. Check that the Ticker API is running and your phone is on the same network.',
      )
    } finally {
      clearTimeout(timer)
      if (running.current === mine) setBusy(false)
    }
  }

  if (sides)
    return (
      <Screen
        // A new list of tests should start at the top, not where the result was scrolled to.
        key="result"
        back={back}
        action={<Button label="Choose two others" secondary onPress={() => show(undefined)} />}
      >
        <Result sides={sides} />
      </Screen>
    )
  return (
    <Screen
      key="choose"
      back={back}
      action={
        <Button
          label="Compare them"
          busy={busy}
          disabled={busy || chosen.length < 2}
          onPress={() => void run(chosen)}
        />
      }
    >
      <Heading title="Compare two tests" note="Choose two to see them side by side." />
      {error ? <Notice message={error} /> : null}
      {flex.saved ? null : <ActivityIndicator color={c.accent} />}
      <View>
        {tests.map((t) => {
          const key = keyOf(t.idea)
          const on = picked.includes(key)
          return (
            <Pressable
              key={key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: busy }}
              disabled={busy}
              // A third choice takes the place of the older one.
              onPress={() =>
                pick(on ? picked.filter((k) => k !== key) : [...picked, key].slice(-2))
              }
              style={({ pressed }) => [
                s.row,
                { gap: 14, alignItems: 'flex-start', opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <View style={{ paddingTop: 12 }}>
                <Checkmark selected={on} />
              </View>
              <View style={{ flex: 1 }}>
                <Row
                  title={t.name}
                  side={pct(t.netPct)}
                  tone={t.netPct}
                  lines={[
                    describe(t.idea),
                    t.checks ? `${t.passed} of ${t.checks} checks passed` : 'Never bought',
                  ]}
                />
              </View>
            </Pressable>
          )
        })}
      </View>
    </Screen>
  )
}

const none: Cell = { text: '—' }
const maybe = (n: number | null | undefined, text: (n: number) => string, toned = false): Cell =>
  n === null || n === undefined ? none : { text: text(n), tone: toned ? n : undefined }

function Result({ sides }: { sides: [Side, Side] }) {
  const [a, b] = sides
  const names: [string, string] = [`1. ${a.test.name}`, `2. ${b.test.name}`]
  const said = versus(a.r, b.r)
  const together = samePeriod(a.r, b.r)
  const pair = useMemo(
    () =>
      sides.map(({ r }) => r.curve.map(([, own]) => (own / r.start - 1) * 100)) as [
        number[],
        number[],
      ],
    [sides],
  )
  const unlike = differences(a.test.idea, b.test.idea)
  const row = (label: string, show: (r: Appraisal) => Cell) => ({
    label,
    cells: [show(a.r), show(b.r)],
  })
  const labels = [...new Set(sides.flatMap(({ r }) => r.checks.map((k) => k.label)))]
  const head = ['', 'No. 1', 'No. 2']
  return (
    <>
      <Heading title="Side by side" note={names.join('\n')} />
      <Card>
        <StyledText as="headline">{said.title}</StyledText>
        <StyledText as="body">{said.text}</StyledText>
      </Card>
      {together ? (
        <Card>
          <PairChart
            pair={pair}
            names={names}
            label={`${names[0]} compared with ${names[1]}`}
            at={(i) => utcDay(a.r.curve[i][0])}
            rest={[monthYear(a.r.from), monthYear(a.r.to - 1)]}
            format={(n) => pct(n)}
          />
          <StyledText>
            Both start with a pretend {usd(a.r.start)}, and costs are included.
          </StyledText>
        </Card>
      ) : null}
      <Section title="The numbers">
        <Table
          head={head}
          width={76}
          rows={[
            ...(together
              ? []
              : [
                  row('Tested from', (r) => ({ text: monthYear(r.from) })),
                  row('Tested to', (r) => ({ text: monthYear(r.to - 1) })),
                ]),
            row('Result', (r) => ({ text: pct(r.result.netPct), tone: r.result.netPct })),
            row('Just holding its coins', (r) => ({
              text: pct(r.hold.netPct),
              tone: r.hold.netPct,
            })),
            row('Worst fall', (r) => ({ text: pct(-r.result.worstFallPct) })),
            row('Worst fall, unlucky order', (r) => maybe(r.order?.roughPct, (n) => pct(-n))),
            row('Trades', (r) => ({ text: count(r.result.trades) })),
            row('Winners', (r) => maybe(r.result.winPct, (n) => `${Math.round(n)}%`)),
            row('Average trade', (r) => maybe(r.result.averagePct, (n) => pct(n, 2), true)),
            row('Money in use', (r) => ({ text: `${Math.round(r.result.investedPct)}%` })),
          ]}
        />
      </Section>
      {labels.length ? (
        <Section title="Checks">
          <Table
            head={head}
            width={76}
            rows={labels.map((label) =>
              row(label, (r) => {
                const check = r.checks.find((k) => k.label === label)
                return check
                  ? { text: check.passed ? 'Passed' : 'Failed', tone: check.passed ? 1 : -1 }
                  : none
              }),
            )}
          />
        </Section>
      ) : null}
      <Section
        title="What is different"
        note={
          unlike.length > 1
            ? 'More than one thing changed, so the numbers can’t say which one mattered.'
            : undefined
        }
      >
        {unlike.length ? (
          <View>
            {unlike.map(({ label, first, second }) => (
              <Row key={label} title={label} lines={[`No. 1: ${first}`, `No. 2: ${second}`]} />
            ))}
          </View>
        ) : (
          <StyledText>These two trade in the same way.</StyledText>
        )}
      </Section>
      {together && a.r.years.length > 1 ? (
        <Fold title="By year" note="See whether one good year did all the work">
          <Table
            head={head}
            width={76}
            rows={a.r.years.map((y, i) => ({
              label: String(y.year),
              cells: [y, b.r.years[i]].map(({ netPct }) => ({ text: pct(netPct), tone: netPct })),
            }))}
          />
        </Fold>
      ) : null}
      <StyledText>
        Past results don’t predict future ones, and none of this is investment advice.
      </StyledText>
    </>
  )
}
