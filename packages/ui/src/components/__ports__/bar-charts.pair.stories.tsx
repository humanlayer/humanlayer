import type { Meta, StoryObj } from '@storybook/react-vite'
import { Island } from '../../effect-ui/Island'
import { StackedBarChart } from '../charts/stacked-bar-chart'
import { StackedBarChart as StackedBarChartUi } from '../charts/stacked-bar-chart.ui'
import { VerticalBarChart } from '../charts/vertical-bar-chart'
import { VerticalBarChart as VerticalBarChartUi } from '../charts/vertical-bar-chart.ui'
import { pairConfig, pairRows } from './bar-charts.pair.ui'

const meta = { title: 'Ports/BarCharts', parameters: { layout: 'centered' } } satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const wrap = (node: React.ReactNode) => <div className="w-[520px]">{node}</div>
const two = ['desktop', 'mobile']
const three = ['desktop', 'mobile', 'tablet']

export const ReactStackedHorizontal: Story = {
  render: () =>
    wrap(<StackedBarChart data={pairRows} xDataKey="label" yDataKeys={three} config={pairConfig} className="h-[300px]" />),
}
export const PortStackedHorizontal: Story = {
  render: () =>
    wrap(
      <Island
        component={StackedBarChartUi}
        props={{ id: 'a', data: pairRows, xDataKey: 'label', yDataKeys: three, config: pairConfig, className: 'h-[300px]' }}
      />,
    ),
}

export const ReactStackedVertical: Story = {
  render: () =>
    wrap(
      <StackedBarChart
        data={pairRows}
        xDataKey="label"
        yDataKeys={two}
        config={pairConfig}
        className="h-[300px]"
        orientation="vertical"
        barCategoryGap="25%"
      />,
    ),
}
export const PortStackedVertical: Story = {
  render: () =>
    wrap(
      <Island
        component={StackedBarChartUi}
        props={{
          id: 'b',
          data: pairRows,
          xDataKey: 'label',
          yDataKeys: two,
          config: pairConfig,
          className: 'h-[300px]',
          orientation: 'vertical',
          barCategoryGap: '25%',
        }}
      />,
    ),
}

export const ReactGroupedHorizontal: Story = {
  render: () =>
    wrap(
      <StackedBarChart
        data={pairRows}
        xDataKey="label"
        yDataKeys={two}
        config={pairConfig}
        className="h-[300px]"
        stacked={false}
        allowDecimals={false}
        yAxisHeadroom={0.1}
      />,
    ),
}
export const PortGroupedHorizontal: Story = {
  render: () =>
    wrap(
      <Island
        component={StackedBarChartUi}
        props={{
          id: 'c',
          data: pairRows,
          xDataKey: 'label',
          yDataKeys: two,
          config: pairConfig,
          className: 'h-[300px]',
          stacked: false,
          allowDecimals: false,
          yAxisHeadroom: 0.1,
        }}
      />,
    ),
}

export const ReactVerticalPlain: Story = {
  render: () =>
    wrap(<VerticalBarChart data={pairRows} xDataKey="label" yDataKeys={two} config={pairConfig} className="h-[300px]" roundedBars />),
}
export const PortVerticalPlain: Story = {
  render: () =>
    wrap(
      <Island
        component={VerticalBarChartUi}
        props={{ id: 'd', data: pairRows, xDataKey: 'label', yDataKeys: two, config: pairConfig, className: 'h-[300px]', roundedBars: true }}
      />,
    ),
}

export const ReactVerticalSingle: Story = {
  render: () =>
    wrap(<VerticalBarChart data={pairRows} xDataKey="label" yDataKeys={['desktop']} config={pairConfig} className="h-[300px]" showLegend={false} />),
}
export const PortVerticalSingle: Story = {
  render: () =>
    wrap(
      <Island
        component={VerticalBarChartUi}
        props={{ id: 'e', data: pairRows, xDataKey: 'label', yDataKeys: ['desktop'], config: pairConfig, className: 'h-[300px]', showLegend: false }}
      />,
    ),
}
