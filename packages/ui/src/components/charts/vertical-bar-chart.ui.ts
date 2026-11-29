import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import type { ChartConfigUi } from '../chart.ui'
import { defaultValueFormat, type ChartRow } from './cartesian.ui'
import { BarChartMessage, BarChartModel, barChartInit, drawBarChart } from './stacked-bar-chart.ui'

export const VerticalBarChartProps = Schema.Struct({
  // Replaces React's useId: it keys the `--color-*` variables, so two charts on a page need two ids.
  id: Schema.String,
  data: opaque<ReadonlyArray<ChartRow>>(),
  xDataKey: Schema.String,
  yDataKeys: Schema.Array(Schema.String),
  config: opaque<ChartConfigUi>(),
  showGrid: Schema.optional(Schema.Boolean),
  showLegend: Schema.optional(Schema.Boolean),
  labelFormat: Schema.optional(opaque<(value: string) => string>()),
  valueFormat: Schema.optional(opaque<(value: number) => string>()),
  className: Schema.optional(Schema.String),
  roundedBars: Schema.optional(Schema.Boolean),
  barCategoryGap: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  maxBarSize: Schema.optional(Schema.Number),
})

// Call: `VerticalBarChart(h, { key?, props: { id, data, xDataKey, yDataKeys, config, roundedBars?, barCategoryGap?, maxBarSize?, labelFormat?, valueFormat?, showGrid?, showLegend?, className? } })`. `id` replaces useId and must be unique per chart on a page.
// recharts is React, so the chart body is drawn by stacked-bar-chart.ui.ts: same layers and class names, with estimated text widths and legend height.
export const VerticalBarChart = Html.component({
  name: 'UiVerticalBarChart',
  props: VerticalBarChartProps,
  model: BarChartModel,
  message: BarChartMessage,
}).make({
  init: barChartInit,
  update: {
    MeasuredChart: ($, { width, height }) => $.evolve({ width, height }),
    MovedPointer: ($, { index, x, y }) => $.evolve({ index, x, y }),
    LeftChart: ($) => $.evolve({ index: -1 }),
  },
  view: (h, model) => {
    const props = h.props
    const labelFormat = props.labelFormat ?? ((value: string) => value)
    const valueFormat = props.valueFormat ?? defaultValueFormat
    const radius: readonly [number, number, number, number] = props.roundedBars ? [0, 4, 4, 0] : [0, 0, 0, 0]
    return drawBarChart(h, model, {
      id: props.id,
      data: props.data,
      xDataKey: props.xDataKey,
      yDataKeys: props.yDataKeys,
      config: props.config,
      showGrid: props.showGrid ?? true,
      showLegend: props.showLegend ?? true,
      className: props.className,
      style: undefined,
      vertical: true,
      stacked: false,
      barCategoryGap: props.barCategoryGap ?? '10%',
      maxBarSize: props.maxBarSize ?? 50,
      allowDecimals: true,
      yAxisHeadroom: undefined,
      labelFormat: (value) => labelFormat(String(value)),
      valueFormat,
      tickFormat: valueFormat,
      radius: () => radius,
      margin: { left: 0, right: 12, top: 20, bottom: 20 },
      yAxisWidth: 120,
      everyCategory: false,
      customTick: undefined,
      tooltipContent: undefined,
      tooltipMinWidth: 'min-w-64',
    })
  },
})
