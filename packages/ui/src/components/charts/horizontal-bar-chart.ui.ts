import { makeCartesianChart } from './cartesian.ui'

// Call: `HorizontalBarChart(h, { key?, props: { id, data, xDataKey, yDataKeys, config, roundedBars?, barCategoryGap?, maxBarSize?, allowDecimals?, yAxisHeadroom?, ... } })`. `id` replaces useId and must be unique per chart on a page.
export const HorizontalBarChart = makeCartesianChart('UiHorizontalBarChart', 'bar')
