import ChevronDown from 'lucide-react-native/icons/chevron-down'
import Search from 'lucide-react-native/icons/search'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { formatShortDate } from './chart'
import { usePreview } from './crypto-ui'
import { PairChart } from './pair-chart'
import { Card, Choice, Fold, Section, StyledText, Table } from './quant-parts'
import { useStockFigures } from './screener-ui'
import { groupOf, groups } from './sectors'
import { parseStock } from './stock'
import {
  alignPrices,
  alignYears,
  compareChoices,
  type FigureRow,
  figureRows,
  type Measure,
  type PeerMeasure,
  peerRows,
  peersOf,
  stockNames,
  tickerOf,
} from './stock-compare'
import { Checkmark, Field, Notice, Screen, s, useColors } from './ui'

const measures = [
  { key: 'sales', label: 'Sales' },
  { key: 'profit', label: 'Profit' },
  { key: 'cash', label: 'Free cash' },
] as const
const measureNotes: Record<Measure, string> = {
  sales: 'How much yearly sales have grown since the first year shown.',
  profit: 'What is left as profit from each $100 of sales.',
  cash: 'What is left as spare cash from each $100 of sales, after investments.',
}
const peerMeasures = [
  { key: 'pe', label: 'P/E' },
  { key: 'revenueYoYPct', label: 'Growth' },
  { key: 'netMarginPct', label: 'Profit' },
  { key: 'fcfYieldPct', label: 'Cash' },
] as const
const peerNotes: Record<PeerMeasure, string> = {
  pe: 'Price to earnings: dollars paid for each $1 of yearly profit.',
  revenueYoYPct: 'Sales growth in the last fiscal year.',
  netMarginPct: 'Profit from each $100 of sales.',
  fcfYieldPct: 'Yearly free cash flow for each $100 of company value.',
}
const terms: [string, string][] = [
  [
    'Price to earnings',
    'What you pay for $1 of yearly profit. A high number means buyers expect growth. There is none after a loss.',
  ],
  [
    'Free cash flow',
    'Cash left after running the business and paying for equipment. Banks and some others don’t report it in a comparable way.',
  ],
  ['Gross margin', 'The part of sales left after making the product.'],
  ['Operating margin', 'The part left after running costs too.'],
  ['Profit margin', 'The part left after everything, including tax.'],
  [
    'Debts vs assets',
    'Everything it owes as a share of everything it owns. Normal levels differ a lot by business.',
  ],
]

export function StockCompare({
  initial,
  now,
  back,
}: {
  initial: string
  now: number
  back: () => void
}) {
  const c = useColors()
  const [other, setOther] = useState(() => peersOf(initial)[0] ?? compareChoices(initial, '')[0])
  const [query, search] = useState<string | null>(null)
  const [attempt, retry] = useState(0)
  const [measure, setMeasure] = useState<Measure>('sales')
  const first = usePreview(`research/${initial}`, parseStock, attempt)
  const second = usePreview(`research/${other}`, parseStock, attempt)
  const a = first.data?.symbol === initial ? first.data : undefined
  const b = second.data?.symbol === other ? second.data : undefined
  const names: [string, string] = [tickerOf(initial), tickerOf(other)]
  const view = useMemo(() => {
    if (!a || !b) return null
    const years = (key: Measure) =>
      alignYears(a.annual?.history ?? [], b.annual?.history ?? [], key)
    return {
      prices: alignPrices(
        { name: tickerOf(a.symbol), history: a.history },
        { name: tickerOf(b.symbol), history: b.history },
      ),
      figures: figureRows(a, b, now),
      years: { sales: years('sales'), profit: years('profit'), cash: years('cash') },
    }
  }, [a, b, now])
  if (query !== null) {
    const matches = compareChoices(initial, query)
    const near = peersOf(initial)
    return (
      <Screen key="picker" back={() => search(null)}>
        <Field
          label={`Compare ${names[0]} with`}
          icon={<Search size={18} color={c.muted} />}
          placeholder="Search by name or symbol"
          value={query}
          onChangeText={search}
          clearButtonMode="while-editing"
        />
        <View>
          {matches.map((symbol) => (
            <Pressable
              key={symbol}
              accessibilityRole="radio"
              accessibilityState={{ checked: symbol === other }}
              onPress={() => {
                setOther(symbol)
                search(null)
              }}
              style={({ pressed }) => [
                s.row,
                {
                  minHeight: 60,
                  borderTopWidth: 1,
                  borderColor: c.line,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[s.label, { color: c.ink }]}>{tickerOf(symbol)}</Text>
                <Text style={[s.small, { color: c.muted }]}>
                  {stockNames[symbol]}
                  {near.includes(symbol) ? ' · Similar business' : ''}
                </Text>
              </View>
              <Checkmark selected={symbol === other} />
            </Pressable>
          ))}
          {!matches.length ? (
            <Text style={[s.body, { color: c.muted }]}>No other stocks match your search.</Text>
          ) : null}
        </View>
      </Screen>
    )
  }
  const loading = first.loading || second.loading
  const missing = !view && !loading
  const years = view?.years[measure]
  const anyYears = view && Object.values(view.years).some(Boolean)
  const lacking = view
    ? [a, b].filter((x) => x && !x.annual).map((x) => tickerOf(x?.symbol ?? ''))
    : []
  return (
    <Screen key="compare" back={back} onRefresh={() => retry((n) => n + 1)} refreshing={loading}>
      <View style={{ gap: 6 }}>
        <View style={[s.row, { flexWrap: 'wrap' }]}>
          <Text accessibilityRole="header" style={[s.title, { color: c.ink }]}>
            {names[0]}
          </Text>
          <Text style={[s.label, { color: c.muted }]}>vs</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Change comparison stock, currently ${stockNames[other]}`}
            onPress={() => search('')}
            style={({ pressed }) => [
              s.row,
              {
                gap: 5,
                paddingHorizontal: 12,
                paddingVertical: 4,
                minHeight: 44,
                borderRadius: 12,
                backgroundColor: c.panel,
                borderWidth: 1,
                borderColor: c.line,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Text style={[s.title, { color: c.ink }]}>{names[1]}</Text>
            <ChevronDown color={c.accent} size={20} />
          </Pressable>
        </View>
        <Text style={[s.small, { color: c.muted }]}>
          {stockNames[initial]} and {stockNames[other]}
        </Text>
      </View>
      {missing ? (
        <Notice
          message={first.note || second.note || 'Couldn’t load both stocks. Pull to retry.'}
        />
      ) : null}
      {view ? (
        <>
          <Card>
            <Text style={[s.label, { color: c.ink }]}>Price change since the same day</Text>
            {'pair' in view.prices ? (
              <PairChart
                key={other}
                pair={view.prices.pair}
                names={names}
                label="Price change of both stocks"
                at={(i) => ('pair' in view.prices ? formatShortDate(view.prices.dates[i]) : '')}
                rest={[
                  `${formatShortDate(view.prices.dates[0])} – ${formatShortDate(view.prices.dates.at(-1) ?? '')}`,
                  'Hold and drag',
                ]}
              />
            ) : (
              <StyledText>{view.prices.reason}</StyledText>
            )}
            <StyledText>
              Daily closes from Alpha Vantage, each in its own currency and without dividends.
            </StyledText>
          </Card>
          <Figures title="Price and value" head={names} rows={view.figures.price} />
          {lacking.length ? (
            <StyledText>
              {`Only prices can be compared here, because Ticker has no yearly figures for ${lacking.join(' and ')}. It reads those from SEC filings of its US companies.`}
            </StyledText>
          ) : null}
          {!lacking.length ? (
            <Figures
              title="The business"
              note="From the last yearly report to the SEC. Fiscal years can end months apart."
              head={names}
              rows={view.figures.business}
            />
          ) : null}
          {anyYears ? (
            <Section title="Year by year" note={measureNotes[measure]}>
              <Choice options={measures} value={measure} onChange={setMeasure} />
              <Card>
                {years ? (
                  <PairChart
                    key={`${other}-${measure}`}
                    pair={years.pair}
                    names={names}
                    label={`${measures.find((x) => x.key === measure)?.label} by fiscal year`}
                    at={(i) => `Fiscal ${years.years[i]}`}
                    rest={[`Fiscal ${years.years[0]} – ${years.years.at(-1)}`, 'Hold and drag']}
                    format={measure === 'sales' ? undefined : (n) => `${n.toFixed(1)}%`}
                    since={measure === 'sales' ? `Since ${years.years[0]}` : 'Of sales'}
                  />
                ) : (
                  <StyledText>
                    One of them doesn’t report this for enough of the same years.
                  </StyledText>
                )}
              </Card>
            </Section>
          ) : null}
          {view.figures.range.length ? (
            <Figures
              title="Value per share in three cases"
              note="Arithmetic from cash flow, sales growth and set assumptions. It isn’t a price target. Open a stock’s page to change the assumptions."
              head={names}
              rows={[view.figures.price[0], ...view.figures.range].filter(Boolean)}
            />
          ) : null}
          <Peers initial={initial} other={other} attempt={attempt} choose={setOther} />
          <Fold title="What these words mean">
            <View style={{ gap: 12 }}>
              {terms.map(([term, text]) => (
                <View key={term} style={{ gap: 2 }}>
                  <Text style={[s.label, { color: c.ink }]}>{term}</Text>
                  <StyledText>{text}</StyledText>
                </View>
              ))}
            </View>
          </Fold>
          <StyledText>
            A higher or lower number isn’t better by itself. This isn’t advice.
          </StyledText>
        </>
      ) : loading ? (
        <ActivityIndicator color={c.accent} />
      ) : null}
    </Screen>
  )
}

function Figures({
  title,
  note,
  head,
  rows,
}: {
  title: string
  note?: string
  head: [string, string]
  rows: FigureRow[]
}) {
  if (!rows.length) return null
  return (
    <Section title={title} note={note}>
      <Table
        head={['', ...head]}
        width={92}
        rows={rows.map(({ label, values }) => ({ label, cells: values.map((text) => ({ text })) }))}
      />
    </Section>
  )
}

function Peers({
  initial,
  other,
  attempt,
  choose,
}: {
  initial: string
  other: string
  attempt: number
  choose: (symbol: string) => void
}) {
  const c = useColors()
  const [measure, setMeasure] = useState<PeerMeasure>('pe')
  const group = groupOf(initial)
  // Only US companies have yearly figures.
  const members = [initial, ...peersOf(initial)].filter((x) => !x.endsWith('.TRT'))
  const useful = !!group && !initial.endsWith('.TRT') && members.length > 1
  const figures = useStockFigures(attempt, useful)
  if (!useful || !group) return null
  const { found, without, middle } = peerRows(members, figures.data?.stocks ?? [], measure)
  const low = Math.min(0, ...found.map((x) => x.value))
  const high = Math.max(0, ...found.map((x) => x.value))
  const place = (n: number) => ((n - low) / (high - low || 1)) * 100
  const text = (n: number) => (measure === 'pe' ? `${n.toFixed(1)}×` : `${n.toFixed(1)}%`)
  const waiting = figures.loading || !!figures.data?.warming
  return (
    <Section title={`In ${groups[group].name}`} note={peerNotes[measure]}>
      <Choice options={peerMeasures} value={measure} onChange={setMeasure} />
      <View>
        {found.map(({ symbol, value }) => {
          const active = symbol === initial || symbol === other
          return (
            <Pressable
              key={symbol}
              accessibilityRole="button"
              accessibilityLabel={`${stockNames[symbol]}, ${text(value)}`}
              accessibilityHint={symbol === initial ? undefined : 'Compares with this stock'}
              disabled={symbol === initial}
              onPress={() => choose(symbol)}
              style={({ pressed }) => [s.row, { minHeight: 44, opacity: pressed ? 0.6 : 1 }]}
            >
              <Text
                style={[
                  s.small,
                  {
                    width: 54,
                    color: active ? c.ink : c.muted,
                    fontWeight: active ? '600' : '400',
                  },
                ]}
              >
                {tickerOf(symbol)}
              </Text>
              <View style={{ flex: 1, height: 12 }}>
                <View
                  style={{
                    position: 'absolute',
                    left: `${place(Math.min(0, value))}%`,
                    width: `${place(Math.max(0, value)) - place(Math.min(0, value))}%`,
                    minWidth: 2,
                    height: 12,
                    borderTopRightRadius: value < 0 ? 0 : 4,
                    borderBottomRightRadius: value < 0 ? 0 : 4,
                    borderTopLeftRadius: value < 0 ? 4 : 0,
                    borderBottomLeftRadius: value < 0 ? 4 : 0,
                    backgroundColor: active ? c.accent : c.muted,
                    opacity: active ? 1 : 0.55,
                  }}
                />
              </View>
              <Text
                style={[
                  s.small,
                  { minWidth: 60, textAlign: 'right', color: c.ink, fontVariant: ['tabular-nums'] },
                ]}
              >
                {text(value)}
              </Text>
            </Pressable>
          )
        })}
        {!found.length ? (
          waiting ? (
            <ActivityIndicator color={c.accent} />
          ) : (
            <StyledText>{figures.note || 'No figures for this group right now.'}</StyledText>
          )
        ) : null}
      </View>
      <StyledText>
        {middle === null ? '' : `The middle of the ${found.length} is ${text(middle)}. `}
        {without.length && found.length
          ? waiting
            ? `Still gathering ${without.map(tickerOf).join(', ')}. `
            : `No figure for ${without.map(tickerOf).join(', ')}. `
          : ''}
        Ticker chose this group, and tapping a company compares it.
      </StyledText>
    </Section>
  )
}
