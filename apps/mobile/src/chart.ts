export type ChartPoint = {
  x: number
  y: number
  value: number
  index: number
}

export type MarketLine = {
  linePath: string
  areaPath: string
  points: ChartPoint[]
  low: number
  high: number
  firstY: number
  lastX: number
  lastY: number
  plotTop: number
  plotBottom: number
  plotLeft: number
  plotRight: number
}

export type ChartFrame = {
  width: number
  height: number
  padLeft?: number
  padRight?: number
  padTop?: number
  padBottom?: number
}

/**
 * Downsamples extremely dense series while preserving exact first, last,
 * and per-bucket minimum/maximum values in chronological order.
 */
export function downsampleSeries(values: number[], maxPoints = 200): number[] {
  if (values.length <= maxPoints || maxPoints < 4) return values
  const interior = values.length - 2
  const buckets = Math.max(1, Math.floor((maxPoints - 2) / 2))
  const result: number[] = [values[0]]
  for (let b = 0; b < buckets; b++) {
    const start = 1 + Math.floor((b * interior) / buckets)
    const end = 1 + Math.floor(((b + 1) * interior) / buckets)
    if (start >= end) continue
    let minIdx = start
    let maxIdx = start
    for (let i = start + 1; i < end; i++) {
      if (values[i] < values[minIdx]) minIdx = i
      if (values[i] > values[maxIdx]) maxIdx = i
    }
    if (minIdx === maxIdx) {
      result.push(values[minIdx])
    } else if (minIdx < maxIdx) {
      result.push(values[minIdx], values[maxIdx])
    } else {
      result.push(values[maxIdx], values[minIdx])
    }
  }
  result.push(values[values.length - 1])
  return result
}

/**
 * Builds a crisp linear market path through every plotted sample, preserving
 * authentic price microstructure (peaks, dips, and flat levels) without overshoot.
 */
export function crispPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return ''
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')
}

export function buildMarketLine(
  values: number[],
  frame: ChartFrame,
  options?: { maxPoints?: number },
): MarketLine | null {
  if (values.length < 2) return null
  const series = options?.maxPoints ? downsampleSeries(values, options.maxPoints) : values
  const padLeft = frame.padLeft ?? 0
  const padRight = frame.padRight ?? 0
  const padTop = frame.padTop ?? 8
  const padBottom = frame.padBottom ?? 8
  const plotLeft = padLeft
  const plotRight = Math.max(plotLeft + 1, frame.width - padRight)
  const plotTop = padTop
  const plotBottom = Math.max(plotTop + 1, frame.height - padBottom)
  const plotWidth = plotRight - plotLeft
  const plotHeight = plotBottom - plotTop

  let low = series[0]
  let high = series[0]
  for (let i = 1; i < series.length; i++) {
    if (series[i] < low) low = series[i]
    if (series[i] > high) high = series[i]
  }
  const span = high - low
  const midY = plotTop + plotHeight / 2
  const yOf = (v: number) => (span === 0 ? midY : plotTop + ((high - v) / span) * plotHeight)

  const points: ChartPoint[] = series.map((value, index) => ({
    x: plotLeft + (index * plotWidth) / (series.length - 1),
    y: yOf(value),
    value,
    index,
  }))
  const linePath = crispPath(points)
  const first = points[0]
  const last = points[points.length - 1]
  const areaPath = `${linePath} L${last.x.toFixed(2)} ${frame.height.toFixed(2)} L${first.x.toFixed(2)} ${frame.height.toFixed(2)} Z`

  return {
    linePath,
    areaPath,
    points,
    low,
    high,
    firstY: first.y,
    lastX: last.x,
    lastY: last.y,
    plotTop,
    plotBottom,
    plotLeft,
    plotRight,
  }
}

export function nearestIndex(x: number, plotLeft: number, plotRight: number, count: number) {
  if (count <= 1) return 0
  const clamped = Math.max(plotLeft, Math.min(plotRight, x))
  const ratio = (clamped - plotLeft) / Math.max(1, plotRight - plotLeft)
  return Math.round(ratio * (count - 1))
}

const shortDateFmt = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

export function formatShortDate(isoDate: string): string {
  const ms = Date.parse(isoDate)
  if (!Number.isFinite(ms)) return isoDate
  return shortDateFmt.format(ms)
}

export function formatChartValue(value: number, fx = false): string {
  if (fx) return value.toFixed(4)
  if (value >= 1000) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: value >= 10000 ? 0 : 2,
    }).format(value)
  }
  if (value >= 1) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value)
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumSignificantDigits: 4,
  }).format(value)
}

export function axisDates(dates: string[]): string[] {
  if (dates.length < 2) return dates.map(formatShortDate)
  if (dates.length === 2) return [formatShortDate(dates[0]), formatShortDate(dates[1])]
  const mid = Math.floor((dates.length - 1) / 2)
  return [
    formatShortDate(dates[0]),
    formatShortDate(dates[mid]),
    formatShortDate(dates[dates.length - 1]),
  ]
}

export function cryptoTimeLabels(count: number, updatedAt: string): string[] {
  const endMs = Date.parse(updatedAt)
  if (!Number.isFinite(endMs) || count < 2) return []
  const spanMs = 7 * 86400000
  const fmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
  return Array.from({ length: count }, (_, i) => {
    const ms = endMs - spanMs * (1 - i / (count - 1))
    return fmt.format(ms)
  })
}
