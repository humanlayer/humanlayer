import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { type ChartConfigUi, ChartContainer, ChartLegendContent, ChartTooltipContent, type ChartPayloadItem } from '../chart.ui'

export const chartPairConfig = {
  desktop: { label: 'Desktop', color: 'hsl(220 70% 50%)' },
  mobile: { label: 'Mobile', theme: { light: 'hsl(30 90% 50%)', dark: 'hsl(30 90% 60%)' } },
}

export const chartPairPayload: ReadonlyArray<ChartPayloadItem> = [
  { dataKey: 'desktop', name: 'desktop', value: 1234.5, color: 'hsl(220 70% 50%)' },
  { dataKey: 'mobile', name: 'mobile', value: 0, color: 'hsl(30 90% 50%)' },
]

export const ChartPairCases = {
  TooltipDot: { part: 'tooltip', indicator: 'dot', single: false, formatted: false },
  TooltipLine: { part: 'tooltip', indicator: 'line', single: true, formatted: false },
  TooltipDashed: { part: 'tooltip', indicator: 'dashed', single: true, formatted: true },
  Legend: { part: 'legend', indicator: 'dot', single: false, formatted: false },
} as const

export const ChartPair = Html.component({
  name: 'ChartPair',
  props: Schema.Struct({
    part: Schema.Literals(['tooltip', 'legend']),
    indicator: Schema.Literals(['dot', 'line', 'dashed']),
    single: Schema.Boolean,
    formatted: Schema.Boolean,
    config: opaque<ChartConfigUi>(),
    payload: opaque<ReadonlyArray<ChartPayloadItem>>(),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { part, indicator, single, formatted, payload, config } = h.props
    const rows = single ? payload.slice(0, 1) : payload
    return ChartContainer(h, {
      id: 'pair',
      config,
      class: 'w-[320px]',
      children: [
        part === 'tooltip'
          ? ChartTooltipContent(h, {
              config,
              active: true,
              payload: rows,
              label: 'desktop',
              indicator,
              valueFormatter: formatted ? (value) => `$${value.toFixed(2)}` : undefined,
            })
          : ChartLegendContent(h, { config, payload }),
      ],
    })
  },
})
