import { makeCartesianChart } from './cartesian.ui'

// Call: `InteractiveLineChart(h, { key?, props: { id, data, xDataKey, yDataKeys, config, ... } })`. `id` replaces useId and must be unique per chart on a page.
// recharts is React, so the chart body is drawn by cartesian.ui.ts: same layers and class names, with estimated text widths and legend height.
export const InteractiveLineChart = makeCartesianChart('UiInteractiveLineChart', 'line')
