import { useState } from 'react'
import { Alert, Text, View } from 'react-native'
import { formatShortDate } from './chart'
import { dateText, type Point, plot, story } from './history'
import { formatCents, type Money } from './holdings'
import type { PortfolioHandle } from './portfolio-ui'
import { PriceChart } from './price-chart'
import { Card, Choice, Section, StyledText, Table } from './quant-parts'
import { Heading, Link, Notice, Screen, s, useColors } from './ui'

const signed = (cents: bigint) =>
  cents ? `${cents > 0n ? '+' : '-'}${formatCents(cents > 0n ? cents : -cents)}` : formatCents(0n)

/** The short version, for the card that opens the page. */
export function historyNote(points: Point[], show: Money, masked: boolean) {
  const told = story(points, show)
  if (!told) return 'Started today. Each day you open Portfolio adds a point.'
  if (masked) return `Recorded since ${dateText(told.from)}.`
  return `${signed(told.change)} since ${dateText(told.from)}, with ${signed(told.prices)} from prices.`
}

const ranges = [
  { key: 30, label: '30 days' },
  { key: 365, label: '1 year' },
  { key: 0, label: 'All' },
]

export function HistoryPage({ book, back }: { book: PortfolioHandle; back: () => void }) {
  const { history, show, masked, busy, error } = book
  const c = useColors()
  const [range, choose] = useState(0)
  const [touched, touch] = useState<number | null>(null)
  const all = history?.points ?? []
  const ago = (p: Point) => (Date.parse(all[all.length - 1].day) - Date.parse(p.day)) / 86400000
  const length = all.length ? ago(all[0]) : 0
  const choices = ranges.filter(({ key }) => key < length)
  const points = range ? all.filter((p) => ago(p) <= range) : all
  const told = story(points, show)
  const chart = plot(points, show)
  const shown = points[(touched === null ? undefined : chart.nearest[touched]) ?? points.length - 1]
  const latest = points.slice(-10).reverse()
  const erase = () =>
    Alert.alert(
      'Delete this history?',
      'Every recorded total will be removed from this phone. Your holdings stay. Recording starts again today.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => void book.forgetHistory() },
      ],
    )
  return (
    <Screen back={back} backDisabled={busy}>
      <Heading title="Your total over time" />
      {!history ? (
        <StyledText as="body">
          Ticker can’t read the history on this phone, so nothing new is recorded. Your holdings
          aren’t affected. Delete it to start again.
        </StyledText>
      ) : shown ? (
        <>
          {choices.length > 1 ? (
            <Choice
              options={choices}
              value={range}
              onChange={(key) => {
                touch(null)
                choose(key)
              }}
            />
          ) : null}
          <View style={{ gap: 2 }}>
            <Text style={[s.title, { color: c.ink, fontVariant: ['tabular-nums'] }]}>
              {masked ? '••••••' : formatCents(shown.value[show])}
            </Text>
            <StyledText>{`${show} · ${dateText(shown.day)}`}</StyledText>
          </View>
          {told ? (
            <>
              <View
                accessible
                accessibilityLabel={`Chart of your total from ${dateText(told.from)} to ${dateText(points[points.length - 1].day)}`}
              >
                <PriceChart
                  values={chart.values}
                  change={null}
                  labels={chart.nearest.map((i) => dateText(points[i].day))}
                  xTicks={[dateText(told.from), dateText(points[points.length - 1].day)]}
                  onScrub={(point) => touch(point?.index ?? null)}
                />
              </View>
              <Section title="What changed it">
                {masked ? (
                  <StyledText as="body">Show balances in Portfolio to see the amounts.</StyledText>
                ) : (
                  <Table
                    head={['', show]}
                    width={128}
                    rows={[
                      {
                        label: `Total on ${dateText(told.from)}`,
                        cells: [{ text: formatCents(told.start) }],
                      },
                      {
                        label: 'Prices and exchange rates',
                        cells: [{ text: signed(told.prices) }],
                      },
                      { label: 'Your own changes', cells: [{ text: signed(told.own) }] },
                      { label: 'Total now', cells: [{ text: formatCents(told.end) }] },
                    ]}
                  />
                )}
                <StyledText>
                  Your own changes are holdings you added, edited or removed. They move the total,
                  but they aren’t a gain or a loss.
                </StyledText>
              </Section>
              {masked ? null : (
                <Section title={latest.length < points.length ? 'Latest days' : 'Recorded days'}>
                  <Table
                    head={['Day', 'Total', 'Prices']}
                    width={104}
                    rows={latest.map((p) => ({
                      // The year only matters when the list goes back that far.
                      label: ago(p) < 300 ? formatShortDate(p.day) : dateText(p.day),
                      cells: [
                        { text: formatCents(p.value[show]) },
                        { text: p === all[0] ? '–' : signed(p.moved[show]) },
                      ],
                    }))}
                  />
                </Section>
              )}
            </>
          ) : (
            <StyledText as="body">
              This is the first day. Open Portfolio on another day, and a line starts here.
            </StyledText>
          )}
          <Card>
            <StyledText as="title">How it works</StyledText>
            <StyledText as="body">
              Ticker writes down your total when you open Portfolio and every price is fresh. Days
              you skip are joined by a straight line, and their moves count on the next day you open
              it.
            </StyledText>
            <StyledText as="body">
              If you change a holding later than you really bought or sold, the prices in between
              count for the old quantity. Dividends, interest and fees aren’t included.
            </StyledText>
            <StyledText as="body">
              The history stays on this phone. Backup in your profile includes it.
            </StyledText>
          </Card>
        </>
      ) : (
        <StyledText as="body">
          Nothing is recorded yet. That happens when every price on Portfolio is fresh.
        </StyledText>
      )}
      {!history || shown ? <Link label="Delete history" disabled={busy} onPress={erase} /> : null}
      {error ? <Notice message={error} /> : null}
    </Screen>
  )
}
