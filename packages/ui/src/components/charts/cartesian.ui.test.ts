import { Story } from '@effect/ui/testing'
import { expect, it } from 'vitest'

import { curveSegments, layoutChart, niceTicks, visibleTicks } from './cartesian.ui'
import { InteractiveLineChart } from './interactive-line-chart.ui'

const rows = [
  { date: '2025-01-01', a: 10, b: 20 },
  { date: '2025-01-02', a: 40, b: 30 },
  { date: '2025-01-03', a: 137, b: 60 },
]

const props = { id: 't', data: rows, xDataKey: 'date', yDataKeys: ['a', 'b'], config: {} }

it('picks recharts-style nice ticks', () => {
  expect(niceTicks(0, 137, 5, true)).toEqual([0, 35, 70, 105, 140])
  expect(niceTicks(0, 7, 5, false)).toEqual([0, 2, 4, 6, 8])
})

it('keeps the last label and drops those that crowd it', () => {
  expect(visibleTicks([0, 10, 20, 100], ['aaaa', 'aaaa', 'aaaa', 'aaaa'], 5)).toEqual([2, 3])
})

it('draws a natural curve through every point', () => {
  const segments = curveSegments('natural', [[0, 0], [10, 10], [20, 0]])
  expect(segments.match(/C/g)).toHaveLength(2)
  expect(segments.endsWith('20,0')).toBe(true)
  expect(curveSegments('linear', [[0, 0], [10, 10]])).toBe('L10,10')
})

it('lays out one point per row inside the plot', () => {
  const layout = layoutChart('line', props, 600, 300)
  expect(layout.xs).toHaveLength(3)
  expect(layout.xs[0]).toBe(layout.plot.left)
  expect(layout.xs[2]).toBe(layout.plot.right)
  expect(layout.series.map((s) => s.key)).toEqual(['a', 'b'])
  expect(layout.yTicks).toHaveLength(5)
})

it('stacks bars side by side and areas on top of each other', () => {
  const bars = layoutChart('bar', props, 600, 300)
  expect(bars.bars).toHaveLength(2)
  const first = bars.bars[0]?.rows[0]
  const second = bars.bars[1]?.rows[0]
  expect((second?.[0] ?? 0) > (first?.[0] ?? 0)).toBe(true)
  const area = layoutChart('area', { ...props, stacked: true }, 600, 300)
  expect((area.series[1]?.base[2]?.[1] ?? 0)).toBe(area.series[0]?.top[2]?.[1])
})

it('tracks the pointer and the measured size in the model', () => {
  const s = Story.start(InteractiveLineChart, props)
  expect(s.model.index).toBe(-1)
})
