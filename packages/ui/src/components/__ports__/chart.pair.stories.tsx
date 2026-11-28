import type { Meta, StoryObj } from '@storybook/react-vite'
import { Island } from '../../effect-ui/Island'
import { ChartContainer, ChartLegendContent, ChartTooltipContent } from '../chart'
import { ChartPair, ChartPairCases, chartPairConfig, chartPairPayload } from './chart.pair.ui'

const meta = { title: 'Ports/Chart', parameters: { layout: 'centered' } } satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const react = (key: keyof typeof ChartPairCases): Story => {
  const c = ChartPairCases[key]
  const payload = c.single ? chartPairPayload.slice(0, 1) : chartPairPayload
  return {
    render: () => (
      <ChartContainer id="pair" config={chartPairConfig} className="w-[320px]">
        {c.part === 'tooltip' ? (
          // @ts-expect-error recharts injects the tooltip props at runtime
          <ChartTooltipContent
            active
            payload={payload}
            label="desktop"
            indicator={c.indicator}
            valueFormatter={c.formatted ? (value: number) => `$${value.toFixed(2)}` : undefined}
          />
        ) : (
          // @ts-expect-error recharts injects the legend props at runtime
          <ChartLegendContent payload={chartPairPayload} />
        )}
      </ChartContainer>
    ),
  }
}

const port = (key: keyof typeof ChartPairCases): Story => ({
  render: () => (
    <Island
      component={ChartPair}
      props={{ ...ChartPairCases[key], config: chartPairConfig, payload: chartPairPayload }}
    />
  ),
})

export const ReactTooltipDot = react('TooltipDot')
export const PortTooltipDot = port('TooltipDot')
export const ReactTooltipLine = react('TooltipLine')
export const PortTooltipLine = port('TooltipLine')
export const ReactTooltipDashed = react('TooltipDashed')
export const PortTooltipDashed = port('TooltipDashed')
export const ReactLegend = react('Legend')
export const PortLegend = port('Legend')
