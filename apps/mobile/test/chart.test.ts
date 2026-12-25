import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  axisDates,
  buildMarketLine,
  crispPath,
  cryptoTimeLabels,
  downsampleSeries,
  formatChartValue,
  formatShortDate,
  nearestIndex,
} from '../src/chart'

test('crisp market line plots every sample in exact order within bounds', () => {
  const values = [100, 100, 145, 92, 92, 160, 118, 121, 159, 95]
  const line = buildMarketLine(values, {
    width: 300,
    height: 200,
    padLeft: 0,
    padRight: 4,
    padTop: 16,
    padBottom: 26,
  })
  assert.ok(line)
  assert.equal(line.points.length, values.length)
  assert.equal(line.low, 92)
  assert.equal(line.high, 160)
  assert.equal(line.firstY, line.points[0].y)
  assert.equal(line.lastX, line.points[values.length - 1].x)
  assert.equal(line.lastY, line.points[values.length - 1].y)
  assert.ok(line.linePath.startsWith('M0.00 '))
  assert.ok(line.areaPath.endsWith(' L0.00 200.00 Z'))
  for (const pt of line.points) {
    assert.ok(pt.y >= line.plotTop - 0.05 && pt.y <= line.plotBottom + 0.05)
    assert.ok(pt.x >= line.plotLeft - 0.05 && pt.x <= line.plotRight + 0.05)
  }
})

test('flat and two-point series stay well-formed without NaN', () => {
  assert.equal(buildMarketLine([], { width: 200, height: 100 }), null)
  assert.equal(buildMarketLine([10], { width: 200, height: 100 }), null)

  const flat = buildMarketLine([50, 50, 50, 50], {
    width: 200,
    height: 100,
    padTop: 10,
    padBottom: 10,
  })
  assert.ok(flat)
  assert.equal(flat.firstY, 50)
  assert.equal(flat.lastY, 50)
  assert.equal(flat.linePath.includes('NaN'), false)
  assert.equal(
    crispPath([
      { x: 0, y: 20 },
      { x: 100, y: 80 },
    ]),
    'M0.00 20.00 L100.00 80.00',
  )
})

test('downsampling preserves full fidelity up to 200 points and retains extrema above that', () => {
  const week168 = Array.from({ length: 168 }, (_, i) => 100 + Math.sin(i / 5) * 10)
  assert.equal(downsampleSeries(week168, 200).length, 168)

  const huge = Array.from({ length: 400 }, (_, i) => {
    if (i === 87) return 42.5
    if (i === 289) return 212.75
    return 100 + Math.sin(i / 7) * 15
  })
  const sampled = downsampleSeries(huge, 120)
  assert.ok(sampled.length <= 120)
  assert.equal(sampled[0], huge[0])
  assert.equal(sampled[sampled.length - 1], huge[huge.length - 1])
  assert.equal(Math.min(...sampled), 42.5)
  assert.equal(Math.max(...sampled), 212.75)
})

test('scrub index mapping, date axis and price formatters are deterministic', () => {
  assert.equal(nearestIndex(-10, 0, 200, 11), 0)
  assert.equal(nearestIndex(0, 0, 200, 11), 0)
  assert.equal(nearestIndex(100, 0, 200, 11), 5)
  assert.equal(nearestIndex(200, 0, 200, 11), 10)
  assert.equal(nearestIndex(500, 0, 200, 11), 10)

  assert.equal(formatChartValue(1.38426, true), '1.3843')
  assert.equal(formatChartValue(214.5, false), '$214.50')
  assert.equal(formatChartValue(98420.55, false), '$98,421')
  assert.equal(formatChartValue(0.004215, false), '$0.004215')

  assert.equal(formatShortDate('2026-12-24'), 'Dec 24')
  assert.deepEqual(axisDates(['2026-11-10', '2026-11-24', '2026-12-10']), [
    'Nov 10',
    'Nov 24',
    'Dec 10',
  ])

  const labels = cryptoTimeLabels(5, '2026-12-24T12:00:00Z')
  assert.equal(labels.length, 5)
  assert.ok(labels.every((l) => l.length > 0))
})
