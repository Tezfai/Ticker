import { Directory, File, Paths } from 'expo-file-system'
import { printToFileAsync } from 'expo-print'
import { shareAsync } from 'expo-sharing'
import ChevronRight from 'lucide-react-native/icons/chevron-right'
import FileText from 'lucide-react-native/icons/file-text'
import Share2 from 'lucide-react-native/icons/share-2'
import { useMemo, useState } from 'react'
import { Platform, Pressable, Share, Text, View } from 'react-native'
import { localDay } from './calendar'
import { useCalendar } from './calendar-ui'
import { formatShortDate } from './chart'
import type { Filing } from './feed'
import {
  buildMemo,
  type MemoBlock,
  memoFile,
  memoHtml,
  memoText,
  memoThesis,
  pageMargin,
} from './memo'
import { PriceChart } from './price-chart'
import { Card, StyledText, Table } from './quant-parts'
import type { StockDetail } from './stock'
import { stockNames, tickerOf } from './stock-compare'
import { directionLabels, type Thesis } from './theses'
import { Button, Checkmark, Heading, Link, Notice, Screen, s, useColors } from './ui'

/** Opens the memo from a stock's page. */
export function MemoLink({ onPress }: { onPress: () => void }) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        {
          gap: 12,
          padding: 14,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: c.line,
          opacity: pressed ? 0.65 : 1,
        },
      ]}
    >
      <FileText size={19} color={c.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[s.label, { color: c.ink }]}>Make a memo</Text>
        <Text style={[s.small, { color: c.muted }]}>A PDF of this stock, to keep or send</Text>
      </View>
      <ChevronRight size={16} color={c.muted} />
    </Pressable>
  )
}

const pdf = { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' }

/** A memo can hold the reader's own view, so earlier ones don't stay behind in the cache. */
function clearOld() {
  const folder = new Directory(Paths.cache, 'Print')
  if (folder.exists) folder.delete()
}

async function sharePdf(html: string, name: string) {
  clearOld()
  const margins = { top: pageMargin, right: pageMargin, bottom: pageMargin, left: pageMargin }
  const file = new File((await printToFileAsync({ html, margins })).uri)
  file.rename(name)
  await shareAsync(file.uri, { ...pdf, dialogTitle: name })
  // On Android the receiving app may still be reading, so that copy goes with the next memo.
  if (Platform.OS === 'ios') clearOld()
}

function Block({ block, ticker }: { block: MemoBlock; ticker: string }) {
  const { title, lines = [], chart, table, note } = block
  const columns = (table?.head.length ?? 1) - 1
  return (
    <Card>
      <StyledText as="title">{title}</StyledText>
      {chart ? (
        <View accessible accessibilityLabel={`Chart of ${ticker} closing prices`}>
          <PriceChart
            values={chart.map((x) => x.close)}
            change={(chart[chart.length - 1].close / chart[0].close - 1) * 100}
            xTicks={[chart[0], chart[chart.length - 1]].map((x) => formatShortDate(x.date))}
            interactive={false}
          />
        </View>
      ) : null}
      {lines.map((line) => (
        <StyledText key={line} as="body">
          {line}
        </StyledText>
      ))}
      {table ? (
        <Table
          head={table.head}
          width={columns > 2 ? 62 : columns > 1 ? 84 : 94}
          rows={table.rows.map(([label, ...cells]) => ({
            label,
            cells: cells.map((text) => ({ text })),
          }))}
        />
      ) : null}
      {note ? <StyledText>{note}</StyledText> : null}
    </Card>
  )
}

export function MemoPage({
  detail,
  filings,
  loadingFilings,
  theses,
  now,
  back,
}: {
  detail: StockDetail
  filings: Filing[] | null
  loadingFilings: boolean
  theses: Thesis[]
  now: number
  back: () => void
}) {
  const c = useColors()
  const { symbol } = detail
  const calendar = useCalendar(0)
  const thesis = memoThesis(theses, symbol)
  const [own, setOwn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const today = localDay(now)
  const memo = useMemo(
    () =>
      buildMemo({
        detail,
        now,
        filings,
        results: calendar.data?.companies.find((x) => x.symbol === symbol && x.to >= today),
        thesis: own ? thesis : undefined,
      }),
    [detail, now, filings, calendar.data, symbol, today, own, thesis],
  )
  const gathering = loadingFilings || (calendar.loading && !calendar.data)

  async function send(job: () => Promise<unknown>) {
    setBusy(true)
    setFailed(false)
    try {
      await job()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen
      back={back}
      action={
        <>
          {failed ? (
            <Notice message="Couldn’t make or send the memo. Try again, or send it as text." />
          ) : null}
          <Button
            label="Save or send PDF"
            icon={<Share2 size={18} color={c.onButton} />}
            busy={busy || gathering}
            onPress={() => void send(() => sharePdf(memoHtml(memo), memoFile(symbol, now)))}
          />
          <Link
            label="Send as text instead"
            disabled={busy || gathering}
            onPress={() => void send(() => Share.share({ message: memoText(memo) }))}
          />
        </>
      }
    >
      <Heading
        title={`${stockNames[symbol]} memo`}
        note="This is what goes into it. Nothing leaves your phone until you send it."
      />
      {thesis ? (
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: own }}
          onPress={() => setOwn(!own)}
          style={({ pressed }) => [s.row, { minHeight: 56, opacity: pressed ? 0.65 : 1 }]}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.label, { color: c.ink }]}>Add my view</Text>
            <Text style={[s.small, { color: c.muted }]}>
              {`Your ${directionLabels[thesis.direction].toLowerCase()} thesis from ${formatShortDate(localDay(Date.parse(thesis.createdAt)))}${thesis.disclosure === 'undisclosed' ? '' : ', and what you said about owning it'}`}
            </Text>
          </View>
          <Checkmark selected={own} />
        </Pressable>
      ) : (
        <StyledText>
          Want your own view in it? Write a thesis lower on the stock’s page first.
        </StyledText>
      )}
      {memo.blocks.map((block) => (
        <Block key={block.title} block={block} ticker={tickerOf(symbol)} />
      ))}
      <StyledText>{memo.foot}</StyledText>
    </Screen>
  )
}
