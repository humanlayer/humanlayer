import { makeCartesianChart } from './cartesian.ui'

// Call: `InteractiveAreaChart(h, { key?, props: { id, data, xDataKey, yDataKeys, config, stacked?, tickFormat?, ... } })`. `id` replaces useId and must be unique per chart on a page.
export const InteractiveAreaChart = makeCartesianChart('UiInteractiveAreaChart', 'area')
