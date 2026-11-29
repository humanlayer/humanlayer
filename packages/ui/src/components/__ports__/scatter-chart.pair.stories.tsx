import type { Meta, StoryObj } from '@storybook/react-vite'
import { Island } from '../../effect-ui/Island'
import { ScatterChart } from '../charts/scatter-chart'
import { ScatterChart as ScatterChartUi } from '../charts/scatter-chart.ui'
import {
  pairConfig,
  pairEdgeMarkers,
  pairLabeled,
  pairPoints,
  pairSigned,
  pairTrend,
} from './scatter-chart.pair.ui'

const meta = { title: 'Ports/ScatterChart', parameters: { layout: 'centered' } } satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const wrap = (node: React.ReactNode) => <div className="w-[520px]">{node}</div>

export const ReactDefault: Story = {
  render: () =>
    wrap(
      <ScatterChart data={pairPoints} config={pairConfig} xLabel="Messages" yLabel="Sessions" className="h-[300px]" />,
    ),
}
export const PortDefault: Story = {
  render: () =>
    wrap(
      <Island
        component={ScatterChartUi}
        props={{
          id: 'default',
          data: pairPoints,
          config: pairConfig,
          xLabel: 'Messages',
          yLabel: 'Sessions',
          className: 'h-[300px]',
        }}
      />,
    ),
}

export const ReactFormatted: Story = {
  render: () =>
    wrap(
      <ScatterChart
        data={pairPoints}
        config={pairConfig}
        xLabel="Messages"
        yLabel="Sessions"
        xFormatter={(value) => `${value.toLocaleString()} msgs`}
        yFormatter={(value) => `${value.toLocaleString()} sessions`}
        xTickFormatter={(value) => `${value}m`}
        showGrid={false}
        allowDecimals={false}
        className="h-[300px]"
      />,
    ),
}
export const PortFormatted: Story = {
  render: () =>
    wrap(
      <Island
        component={ScatterChartUi}
        props={{
          id: 'formatted',
          data: pairPoints,
          config: pairConfig,
          xLabel: 'Messages',
          yLabel: 'Sessions',
          xFormatter: (value: number) => `${value.toLocaleString()} msgs`,
          yFormatter: (value: number) => `${value.toLocaleString()} sessions`,
          xTickFormatter: (value: number) => `${value}m`,
          showGrid: false,
          allowDecimals: false,
          className: 'h-[300px]',
        }}
      />,
    ),
}

export const ReactTrend: Story = {
  render: () =>
    wrap(
      <ScatterChart
        data={pairPoints}
        config={pairConfig}
        xLabel="Messages"
        yLabel="Sessions"
        trendLine={pairTrend}
        className="h-[300px]"
      />,
    ),
}
export const PortTrend: Story = {
  render: () =>
    wrap(
      <Island
        component={ScatterChartUi}
        props={{
          id: 'trend',
          data: pairPoints,
          config: pairConfig,
          xLabel: 'Messages',
          yLabel: 'Sessions',
          trendLine: pairTrend,
          className: 'h-[300px]',
        }}
      />,
    ),
}

export const ReactLabeled: Story = {
  render: () =>
    wrap(
      <ScatterChart
        data={pairLabeled}
        config={pairConfig}
        xLabel="Messages"
        yLabel="Sessions"
        trendLine={{ slope: 0.03, intercept: 1.5 }}
        showAxisTitles
        showPointLabels
        highlightedId="Mar 7"
        onPointClick={() => undefined}
        className="h-[300px]"
      />,
    ),
}
export const PortLabeled: Story = {
  render: () =>
    wrap(
      <Island
        component={ScatterChartUi}
        props={{
          id: 'labeled',
          data: pairLabeled,
          config: pairConfig,
          xLabel: 'Messages',
          yLabel: 'Sessions',
          trendLine: { slope: 0.03, intercept: 1.5 },
          showAxisTitles: true,
          showPointLabels: true,
          highlightedId: 'Mar 7',
          clickable: true,
          className: 'h-[300px]',
        }}
      />,
    ),
}

export const ReactSizedEdges: Story = {
  render: () =>
    wrap(
      <ScatterChart
        data={pairSigned}
        config={pairConfig}
        xLabel="Lines"
        yLabel="Net"
        yDomain={[-60, 80]}
        showZeroLine
        edgeMarkers={pairEdgeMarkers}
        sizeKey="x"
        sizeRange={[40, 200]}
        pointFill={(point) => (point.y < 0 ? 'var(--chart-3)' : undefined)}
        className="h-[300px]"
      />,
    ),
}
export const PortSizedEdges: Story = {
  render: () =>
    wrap(
      <Island
        component={ScatterChartUi}
        props={{
          id: 'edges',
          data: pairSigned,
          config: pairConfig,
          xLabel: 'Lines',
          yLabel: 'Net',
          yDomain: [-60, 80] as [number, number],
          showZeroLine: true,
          edgeMarkers: pairEdgeMarkers,
          sizeKey: 'x',
          sizeRange: [40, 200] as [number, number],
          pointFill: (point: { y: number }) => (point.y < 0 ? 'var(--chart-3)' : undefined),
          className: 'h-[300px]',
        }}
      />,
    ),
}
