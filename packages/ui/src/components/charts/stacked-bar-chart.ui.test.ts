import { expect, it } from 'vitest'

import { layoutBars, type BarChartSpec } from './stacked-bar-chart.ui'

const spec = (over: Partial<BarChartSpec>): BarChartSpec => ({
  id: 't',
  data: [
    { label: 'a', x: 10, y: 30 },
    { label: 'b', x: 20, y: 20 },
  ],
  xDataKey: 'label',
  yDataKeys: ['x', 'y'],
  config: {},
  showGrid: true,
  showLegend: true,
  className: undefined,
  style: undefined,
  vertical: false,
  stacked: true,
  barCategoryGap: '10%',
  maxBarSize: 50,
  allowDecimals: true,
  yAxisHeadroom: undefined,
  labelFormat: String,
  valueFormat: String,
  tickFormat: String,
  radius: () => [0, 0, 0, 0],
  margin: { left: 12, right: 12, top: 20, bottom: 20 },
  yAxisWidth: 120,
  everyCategory: false,
  customTick: undefined,
  tooltipContent: undefined,
  tooltipMinWidth: 'min-w-64',
  ...over,
})

it('stacks the series of a category into one bar', () => {
  const { bars } = layoutBars(spec({}), 600, 300)
  const [x, y] = bars
  expect(x?.rects[0]?.x).toBe(y?.rects[0]?.x)
  expect(y?.rects[0]?.y).toBeCloseTo((x?.rects[0]?.y ?? 0) - (y?.rects[0]?.height ?? 0))
})

it('puts grouped bars side by side and grows vertical bars sideways', () => {
  const grouped = layoutBars(spec({ stacked: false }), 600, 300).bars
  expect(grouped[0]?.rects[0]?.x).toBeLessThan(grouped[1]?.rects[0]?.x ?? 0)
  const sideways = layoutBars(spec({ vertical: true }), 600, 300)
  expect(sideways.bars[0]?.rects[0]?.x).toBe(sideways.plot.left)
  expect(sideways.centers[1]).toBeGreaterThan(sideways.centers[0] ?? 0)
})
