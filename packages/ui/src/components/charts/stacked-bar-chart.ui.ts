import { Mount, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { ChartContainer, ChartLegendContent, ChartTooltipContent, type ChartConfigUi } from '../chart.ui'
import { defaultValueFormat, visibleTicks, type ChartRow } from './cartesian.ui'

// recharts has no vanilla core: the stacked and the sideways bar charts are drawn here with recharts' layers and class names,
// like cartesian.ui.ts does for the upright ones. `drawBarChart` is shared with vertical-bar-chart.ui.ts.

const X_AXIS_HEIGHT = 30
const Y_AXIS_WIDTH = 60
const LEGEND_HEIGHT = 28
const TOOLTIP_WIDTH = 256
const TICK_SIZE = 6
const BAR_GAP = 4
const TICK_ROW_HEIGHT = 12

type Radius = readonly [number, number, number, number]
type Margin = { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }

// What recharts handed a custom tick element.
export interface CustomTickInput {
  readonly x: number
  readonly y: number
  readonly index: number
  readonly payload: { readonly value: unknown; readonly index: number }
  readonly textAnchor: string
}

export type CustomTick = <Msg>(h: Html.H<Msg>, tick: CustomTickInput) => View.Input<Msg>

// What recharts handed a custom tooltip element.
export interface CustomTooltipInput {
  readonly active: boolean
  readonly payload: ReadonlyArray<{
    readonly dataKey: string
    readonly name: string
    readonly value: number
    readonly color: string
    readonly fill: string
    readonly stroke: string
  }>
  readonly label: unknown
  readonly config: ChartConfigUi
}

export type CustomTooltip = <Msg>(h: Html.H<Msg>, tooltip: CustomTooltipInput) => View.Input<Msg>

export interface BarChartSpec {
  readonly id: string
  readonly data: ReadonlyArray<ChartRow>
  readonly xDataKey: string
  readonly yDataKeys: ReadonlyArray<string>
  readonly config: ChartConfigUi
  readonly showGrid: boolean
  readonly showLegend: boolean
  readonly className: string | undefined
  readonly style: Readonly<Record<string, string>> | undefined
  readonly vertical: boolean
  readonly stacked: boolean
  readonly barCategoryGap: string | number
  readonly maxBarSize: number
  readonly allowDecimals: boolean
  readonly yAxisHeadroom: number | undefined
  readonly labelFormat: (value: unknown) => string
  readonly valueFormat: (value: number) => string
  readonly tickFormat: (value: number) => string
  readonly radius: (index: number) => Radius
  readonly margin: Margin
  readonly yAxisWidth: number
  // recharts drops a category label that would overlap its neighbour unless the axis sets `interval={0}`.
  readonly everyCategory: boolean
  readonly customTick: CustomTick | undefined
  readonly tooltipContent: CustomTooltip | undefined
  readonly tooltipMinWidth: string
}

const numberOf = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

const fmt = (n: number) => String(Math.round(n * 100) / 100)

const gapOf = (gap: string | number, band: number) => {
  if (typeof gap === 'number') {
    return gap
  }
  return gap.endsWith('%') ? (band * Number.parseFloat(gap)) / 100 : Number.parseFloat(gap)
}

// recharts' Rectangle path: corner radii are clamped to half the shorter side.
const rectPath = (x: number, y: number, w: number, h: number, radius: Radius) => {
  if (w === 0 || h === 0) {
    return ''
  }
  const max = Math.min(Math.abs(w) / 2, Math.abs(h) / 2)
  const [r0, r1, r2, r3] = radius.map((r) => Math.min(max, r))
  if (max <= 0 || (r0 === 0 && r1 === 0 && r2 === 0 && r3 === 0)) {
    return `M ${fmt(x)},${fmt(y)} h ${fmt(w)} v ${fmt(h)} h ${fmt(-w)} Z`
  }
  const a = r0 ?? 0
  const b = r1 ?? 0
  const c = r2 ?? 0
  const d = r3 ?? 0
  let path = `M ${fmt(x)},${fmt(y + a)}`
  if (a > 0) {
    path += `A ${fmt(a)},${fmt(a)},0,0,1,${fmt(x + a)},${fmt(y)}`
  }
  path += `L ${fmt(x + w - b)},${fmt(y)}`
  if (b > 0) {
    path += `A ${fmt(b)},${fmt(b)},0,0,1,${fmt(x + w)},${fmt(y + b)}`
  }
  path += `L ${fmt(x + w)},${fmt(y + h - c)}`
  if (c > 0) {
    path += `A ${fmt(c)},${fmt(c)},0,0,1,${fmt(x + w - c)},${fmt(y + h)}`
  }
  path += `L ${fmt(x + d)},${fmt(y + h)}`
  if (d > 0) {
    path += `A ${fmt(d)},${fmt(d)},0,0,1,${fmt(x)},${fmt(y + h - d)}`
  }
  return `${path} Z`
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

interface BarRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface BarLayout {
  readonly plot: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
  // Where each value tick sits along the value axis, and its label.
  readonly valueTicks: ReadonlyArray<{ readonly at: number; readonly label: string }>
  // The centre of each category along the category axis.
  readonly centers: ReadonlyArray<number>
  readonly band: number
  readonly categoryTicks: ReadonlyArray<{ readonly index: number; readonly at: number }>
  readonly bars: ReadonlyArray<{ readonly key: string; readonly rects: ReadonlyArray<BarRect> }>
}

const roundTo = (value: number) => Math.round(value * 1e10) / 1e10

// recharts' nice ticks: the step is the rough step rounded up to a multiple of 0.05 of its power of ten. (cartesian.ui.ts's
// `niceTicks` leaves float noise in the step, which `allowDecimals: false` then rounds up a whole unit.)
export const niceTicks = (min: number, max: number, count: number, allowDecimals: boolean): ReadonlyArray<number> => {
  const top = max > min ? max : min + 1
  const rough = (top - min) / (count - 1)
  const digits = Math.floor(Math.log10(rough)) + 1
  const ratio = rough / 10 ** digits
  const stepped = roundTo(Math.ceil(roundTo(ratio / 0.05)) * 0.05 * 10 ** digits)
  const step = allowDecimals ? stepped : Math.max(1, Math.ceil(stepped))
  const start = Math.floor(min / step) * step
  const ticks: Array<number> = [roundTo(start)]
  while ((ticks[ticks.length - 1] ?? start) < top - 1e-9) {
    ticks.push(roundTo(start + ticks.length * step))
  }
  return ticks
}

// recharts keeps an explicit domain as it is: the nice ticks below its end, then the end itself.
const fixedDomainTicks = (max: number, allowDecimals: boolean): ReadonlyArray<number> => {
  const values = [...niceTicks(0, max, 5, allowDecimals).filter((tick) => tick < max - 1e-9), max]
  if (allowDecimals) {
    return values
  }
  const rounded = values.map((value) => Math.round(value))
  const last = rounded.length - 1
  return last > 0 && rounded[last] === rounded[last - 1] ? rounded.slice(0, last) : rounded
}

export const layoutBars = (spec: BarChartSpec, width: number, height: number): BarLayout => {
  const { margin, vertical } = spec
  const keys = spec.yDataKeys
  const rows = spec.data

  const rowMax = (row: ChartRow) =>
    spec.stacked
      ? keys.reduce((sum, key) => sum + numberOf(row[key]), 0)
      : Math.max(0, ...keys.map((key) => numberOf(row[key])))
  const dataMax = Math.max(0, ...rows.map(rowMax))
  const dataMin = Math.min(0, ...rows.flatMap((row) => keys.map((key) => numberOf(row[key]))))
  const headroomMax = spec.yAxisHeadroom && dataMax > 0 ? Math.ceil(dataMax * (1 + spec.yAxisHeadroom)) : undefined
  const ticks =
    headroomMax === undefined
      ? niceTicks(dataMin, dataMax, 5, spec.allowDecimals)
      : fixedDomainTicks(headroomMax, spec.allowDecimals)
  const d0 = ticks[0] ?? 0
  const d1 = ticks[ticks.length - 1] ?? 1

  const legendHeight = spec.showLegend ? LEGEND_HEIGHT : 0
  const left = margin.left + (vertical ? spec.yAxisWidth : Y_AXIS_WIDTH)
  const plot = {
    left,
    right: Math.max(left, width - margin.right),
    top: margin.top,
    bottom: Math.max(margin.top, height - margin.bottom - legendHeight - X_AXIS_HEIGHT),
  }

  const valueStart = vertical ? plot.left : plot.bottom
  const valueLength = vertical ? plot.right - plot.left : plot.top - plot.bottom
  const scale = (value: number) => valueStart + ((value - d0) / (d1 - d0 || 1)) * valueLength

  const categoryStart = vertical ? plot.top : plot.left
  const categoryLength = vertical ? plot.bottom - plot.top : plot.right - plot.left
  const count = rows.length
  const band = count > 0 ? categoryLength / count : 0
  const centers = rows.map((_, i) => categoryStart + band * (i + 0.5))

  // recharts' bar positions: one group per stack (or per series when grouped), centred in what the category gap leaves.
  const groups = spec.stacked ? 1 : Math.max(1, keys.length)
  const gap = gapOf(spec.barCategoryGap, band)
  const barGap = band - 2 * gap - (groups - 1) * BAR_GAP <= 0 ? 0 : BAR_GAP
  const rawSize = (band - 2 * gap - (groups - 1) * barGap) / groups
  const originalSize = rawSize > 1 ? Math.round(rawSize) : rawSize
  const barSize = Math.min(originalSize, spec.maxBarSize)
  const offsetOf = (group: number) => gap + (groups * (originalSize - barSize)) / 2 + (barSize + barGap) * group

  const running = rows.map(() => 0)
  const bars = keys.map((key, k) => ({
    key,
    rects: rows.map((row, i): BarRect => {
      const value = numberOf(row[key])
      const below = spec.stacked ? (running[i] ?? 0) : 0
      if (spec.stacked) {
        running[i] = below + value
      }
      const from = scale(below)
      const to = scale(below + value)
      const across = categoryStart + band * i + offsetOf(spec.stacked ? 0 : k)
      const along = Math.min(from, to)
      const extent = Math.abs(to - from)
      return vertical
        ? { x: along, y: across, width: extent, height: barSize }
        : { x: across, y: along, width: barSize, height: extent }
    }),
  }))

  const labels = rows.map((row) => spec.labelFormat(row[spec.xDataKey]))
  const categoryTicks = categoryTickIndexes(spec, centers, labels)

  return {
    plot,
    valueTicks: ticks.map((tick) => ({ at: scale(tick), label: spec.tickFormat(tick) })),
    centers,
    band,
    categoryTicks,
    bars,
  }
}

// `preserveEnd` with recharts' default `minTickGap` of 5 on the sideways axis, where a label is one text row tall.
const verticalCategoryTicks = (centers: ReadonlyArray<number>) => {
  const kept: Array<number> = []
  let edge = Number.POSITIVE_INFINITY
  for (let i = centers.length - 1; i >= 0; i--) {
    const at = centers[i] ?? 0
    if (at + TICK_ROW_HEIGHT / 2 + 5 <= edge) {
      kept.push(i)
      edge = at - TICK_ROW_HEIGHT / 2
    }
  }
  return kept.reverse()
}

const categoryTickIndexes = (spec: BarChartSpec, centers: ReadonlyArray<number>, labels: ReadonlyArray<string>) => {
  const indexes = (() => {
    if (spec.everyCategory) {
      return centers.map((_, i) => i)
    }
    return spec.vertical ? verticalCategoryTicks(centers) : visibleTicks(centers, labels, 32)
  })()
  return indexes.map((index) => ({ index, at: centers[index] ?? 0 }))
}

// ---------------------------------------------------------------------------
// Mount: measures the chart box and follows the pointer
// ---------------------------------------------------------------------------

type BarSignal =
  | { readonly kind: 'measured'; readonly width: number; readonly height: number }
  | { readonly kind: 'moved'; readonly index: number; readonly x: number; readonly y: number }
  | { readonly kind: 'left' }

export const TrackBarChart = Mount.makeStream(
  'TrackBarChart',
  {
    args: {
      left: Schema.Number,
      right: Schema.Number,
      top: Schema.Number,
      bottom: Schema.Number,
      vertical: Schema.Boolean,
      centers: Schema.Array(Schema.Number),
    },
  },
  (node: HTMLElement, args, changes) =>
    Stream.callback<BarSignal>(
      Effect.fnUntraced(function* (queue) {
        let area = args
        const container = node.closest('.recharts-responsive-container') ?? node
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const observer = new ResizeObserver(() => {
              const rect = container.getBoundingClientRect()
              Queue.offerUnsafe(queue, { kind: 'measured', width: rect.width, height: rect.height })
            })
            const onMove = (event: PointerEvent) => {
              const rect = node.getBoundingClientRect()
              const x = event.clientX - rect.left
              const y = event.clientY - rect.top
              const inside = x >= area.left && x <= area.right && y >= area.top && y <= area.bottom
              if (!inside || area.centers.length === 0) {
                Queue.offerUnsafe(queue, { kind: 'left' })
                return
              }
              const along = area.vertical ? y : x
              let index = 0
              area.centers.forEach((center, i) => {
                if (Math.abs(center - along) < Math.abs((area.centers[index] ?? 0) - along)) {
                  index = i
                }
              })
              Queue.offerUnsafe(queue, { kind: 'moved', index, x, y })
            }
            const onLeave = () => Queue.offerUnsafe(queue, { kind: 'left' })
            observer.observe(container)
            node.addEventListener('pointermove', onMove)
            node.addEventListener('pointerleave', onLeave)
            return { observer, onMove, onLeave }
          }),
          ({ observer, onMove, onLeave }) =>
            Effect.sync(() => {
              observer.disconnect()
              node.removeEventListener('pointermove', onMove)
              node.removeEventListener('pointerleave', onLeave)
            }),
        )
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            area = next
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

// ---------------------------------------------------------------------------
// Component pieces shared by the bar charts
// ---------------------------------------------------------------------------

export const BarChartMessage = UiSchema.TaggedEnum({
  MeasuredChart: { width: Schema.Number, height: Schema.Number },
  MovedPointer: { index: Schema.Number, x: Schema.Number, y: Schema.Number },
  LeftChart: {},
})

export type BarChartMessage = typeof BarChartMessage.Type

export const BarChartModel = Schema.Struct({
  width: Schema.Number,
  height: Schema.Number,
  // -1 when the pointer is outside the plot.
  index: Schema.Number,
  x: Schema.Number,
  y: Schema.Number,
})
export type BarChartModel = typeof BarChartModel.Type

export const barChartInit = (): BarChartModel => ({ width: 0, height: 0, index: -1, x: 0, y: 0 })

const toMessage = (signal: BarSignal) => {
  switch (signal.kind) {
    case 'measured':
      // recharts' ResponsiveContainer rounds the measured box.
      return BarChartMessage.MeasuredChart({ width: Math.round(signal.width), height: Math.round(signal.height) })
    case 'moved':
      return BarChartMessage.MovedPointer({ index: signal.index, x: signal.x, y: signal.y })
    default:
      return BarChartMessage.LeftChart()
  }
}

const colorOf = (key: string) => `var(--color-${key})`

export const drawBarChart = (h: Html.H<BarChartMessage>, model: BarChartModel, spec: BarChartSpec) => {
  const { width, height } = model
  const layout = layoutBars(spec, width, height)
  const { plot } = layout
  const { margin, vertical } = spec
  const measured = width > 0 && height > 0
  const active = measured && model.index >= 0 && model.index < spec.data.length
  const row = active ? spec.data[model.index] : undefined
  const activeAt = layout.centers[model.index] ?? 0

  const gridLines = (ticks: ReadonlyArray<{ readonly at: number }>) =>
    ticks.map((tick, i) =>
      h.line.key(String(i)).attrs({
        'stroke-dasharray': '3 3',
        stroke: '#ccc',
        fill: 'none',
        x1: String(vertical ? tick.at : plot.left),
        x2: String(vertical ? tick.at : plot.right),
        y1: String(vertical ? plot.top : tick.at),
        y2: String(vertical ? plot.bottom : tick.at),
      }),
    )
  const grid = spec.showGrid
    ? h.g
        .class('recharts-layer recharts-cartesian-grid')
        .children(
          h.g
            .class(vertical ? 'recharts-cartesian-grid-vertical' : 'recharts-cartesian-grid-horizontal')
            .children(gridLines(layout.valueTicks)),
        )
    : null

  const categoryLabel = (index: number) => spec.labelFormat(spec.data[index]?.[spec.xDataKey])

  const tickLabel = (
    key: string,
    body: View.Input<BarChartMessage> | null,
  ) => h.g.key(key).class('recharts-layer recharts-cartesian-axis-tick-label').children(body)

  const categoryLabelNode = (tick: { readonly index: number; readonly at: number }) => {
    const x = vertical ? plot.left - TICK_SIZE - 10 : tick.at
    const y = vertical ? tick.at : plot.bottom + TICK_SIZE + 10
    const anchor = vertical ? 'end' : 'middle'
    if (spec.customTick !== undefined) {
      return tickLabel(
        String(tick.index),
        spec.customTick(h, {
          x,
          y,
          index: tick.index,
          payload: { value: spec.data[tick.index]?.[spec.xDataKey], index: tick.index },
          textAnchor: anchor,
        }),
      )
    }
    return tickLabel(
      String(tick.index),
      h.svgText
        .attrs({
          stroke: 'none',
          x: String(x),
          y: String(y),
          'text-anchor': anchor,
          fill: '#666',
        })
        .class('recharts-text recharts-cartesian-axis-tick-value')
        .children(h.tspan.attrs({ x: String(x), dy: vertical ? '0.355em' : '0.71em' }).children(categoryLabel(tick.index))),
    )
  }

  const valueLabelNode = (tick: { readonly at: number; readonly label: string }, i: number) => {
    const x = vertical ? tick.at : plot.left - TICK_SIZE - 2
    const y = vertical ? plot.bottom + TICK_SIZE + 2 : tick.at
    return tickLabel(
      String(i),
      h.svgText
        .attrs({
          stroke: 'none',
          x: String(x),
          y: String(y),
          'text-anchor': vertical ? 'middle' : 'end',
          fill: '#666',
        })
        .class('recharts-text recharts-cartesian-axis-tick-value')
        .children(h.tspan.attrs({ x: String(x), dy: vertical ? '0.71em' : '0.355em' }).children(tick.label)),
    )
  }

  // recharts 3 keeps the tick lines (none here) in the axis and draws the labels apart from it, so the container's
  // `.recharts-cartesian-axis-tick text` rule never reaches them.
  const axis = (kind: 'x' | 'y', tickCount: number) =>
    h.g
      .class(`recharts-layer recharts-cartesian-axis recharts-${kind}Axis ${kind}Axis`)
      .children(
        h.g
          .class(`recharts-cartesian-axis-ticks recharts-${kind}Axis-ticks`)
          .children(
            h.g
              .class(`recharts-cartesian-axis-tick-lines recharts-${kind}Axis-tick-lines`)
              .children(
                Array.from({ length: tickCount }, (_, i) =>
                  h.g.key(String(i)).class('recharts-layer recharts-cartesian-axis-tick'),
                ),
              ),
          ),
      )
  const labels = (kind: 'x' | 'y', nodes: View.Children<BarChartMessage>) =>
    h.g.class(`recharts-cartesian-axis-tick-labels recharts-${kind}Axis-tick-labels`).children(nodes)

  const categoryAxis = axis(vertical ? 'y' : 'x', layout.categoryTicks.length)
  const valueAxis = axis(vertical ? 'x' : 'y', layout.valueTicks.length)
  const categoryLabels = labels(vertical ? 'y' : 'x', layout.categoryTicks.map(categoryLabelNode))
  const valueLabels = labels(vertical ? 'x' : 'y', layout.valueTicks.map(valueLabelNode))

  const cursor = active
    ? h.path.class('recharts-rectangle recharts-tooltip-cursor').attrs({
        fill: '#ccc',
        'fill-opacity': '0.3',
        stroke: 'none',
        'pointer-events': 'none',
        d: vertical
          ? `M${fmt(plot.left)},${fmt(plot.top + layout.band * model.index)}h${fmt(plot.right - plot.left)}v${fmt(layout.band)}h${fmt(plot.left - plot.right)}Z`
          : `M${fmt(plot.left + layout.band * model.index)},${plot.top}h${fmt(layout.band)}v${fmt(plot.bottom - plot.top)}h${fmt(-layout.band)}Z`,
      })
    : null

  const barLayers = layout.bars.map((bar, index) =>
    h.g
      .key(bar.key)
      .class('recharts-layer recharts-bar')
      .children(
        h.g
          .class('recharts-layer recharts-bar-rectangles')
          .children(
            bar.rects.map((rect, i) =>
              h.g
                .key(String(i))
                .class('recharts-layer recharts-bar-rectangle')
                .children(
                  h.g
                    .class('recharts-layer recharts-inactive-bar')
                    .children(
                      h.path
                        .class('recharts-rectangle')
                        .attrs({
                          fill: colorOf(bar.key),
                          d: rectPath(rect.x, rect.y, rect.width, rect.height, spec.radius(index)),
                        }),
                    ),
                ),
            ),
          ),
      ),
  )

  const payload = spec.yDataKeys.map((key) => ({
    dataKey: key,
    name: key,
    value: row === undefined ? null : numberOf(row[key]),
    color: colorOf(key),
    stroke: colorOf(key),
    fill: colorOf(key),
  }))
  const tooltipHeight = 34 + 16 * spec.yDataKeys.length
  const pointerX = vertical ? model.x : activeAt
  const pointerY = vertical ? activeAt : model.y
  const flip = pointerX + 10 + TOOLTIP_WIDTH > width
  const tooltipX = Math.max(0, flip ? pointerX - 10 - TOOLTIP_WIDTH : pointerX + 10)
  const tooltipY = Math.max(0, Math.min(pointerY + 10, height - tooltipHeight))
  const tooltipBody = () => {
    if (row === undefined) {
      return null
    }
    if (spec.tooltipContent !== undefined) {
      return spec.tooltipContent(h, {
        active: true,
        payload: payload.map((item) => ({ ...item, value: item.value ?? 0 })),
        label: row[spec.xDataKey],
        config: spec.config,
      })
    }
    return ChartTooltipContent(h, {
      config: spec.config,
      active: true,
      payload,
      label: row[spec.xDataKey],
      class: spec.tooltipMinWidth,
      hideLabel: false,
      labelFormatter: (label) => spec.labelFormat(label),
      valueFormatter: spec.valueFormat,
      indicator: 'dot',
    })
  }
  const tooltip = h.div
    .class('recharts-tooltip-wrapper')
    .style({
      pointerEvents: 'none',
      visibility: active ? 'visible' : 'hidden',
      position: 'absolute',
      top: '0px',
      left: '0px',
      transform: `translate(${fmt(tooltipX)}px, ${fmt(tooltipY)}px)`,
      transition: 'transform 400ms ease',
    })
    .children(tooltipBody())

  const legend =
    spec.showLegend && measured
      ? h.div
          .class('recharts-legend-wrapper')
          .style({
            position: 'absolute',
            width: `${Math.max(0, width - margin.left - margin.right)}px`,
            height: 'auto',
            left: `${margin.left}px`,
            bottom: `${margin.bottom}px`,
          })
          .children(
            ChartLegendContent(h, {
              config: spec.config,
              payload: spec.yDataKeys.map((key) => ({ dataKey: key, value: key, color: colorOf(key) })),
            }),
          )
      : null

  const surface = measured
    ? h.svg
        .class('recharts-surface')
        .attrs({ width: String(width), height: String(height), viewBox: `0 0 ${width} ${height}` })
        .style({ width: '100%', height: '100%' })
        .children(grid, cursor, barLayers, categoryAxis, valueAxis, categoryLabels, valueLabels)
    : null

  const container = ChartContainer(h, {
    id: spec.id,
    config: spec.config,
    class: cn(spec.className, 'min-h-[100px]'),
    children: [
      h.div
        .class('recharts-wrapper')
        .attrs({ width: String(width), height: String(height) })
        .style({ position: 'relative', cursor: 'default', width: `${width}px`, height: `${height}px` })
        .onMount(
          TrackBarChart({
            left: plot.left,
            right: plot.right,
            top: plot.top,
            bottom: plot.bottom,
            vertical,
            centers: layout.centers,
          }).pipe(Mount.map(toMessage)),
        )
        .children(tooltip, legend, surface),
    ],
  })
  return spec.style === undefined ? container : container.style(spec.style)
}

// ---------------------------------------------------------------------------
// StackedBarChart
// ---------------------------------------------------------------------------

export const StackedBarChartProps = Schema.Struct({
  // Replaces React's useId: it keys the `--color-*` variables, so two charts on a page need two ids.
  id: Schema.String,
  data: opaque<ReadonlyArray<ChartRow>>(),
  xDataKey: Schema.String,
  yDataKeys: Schema.Array(Schema.String),
  config: opaque<ChartConfigUi>(),
  showGrid: Schema.optional(Schema.Boolean),
  showLegend: Schema.optional(Schema.Boolean),
  labelFormat: Schema.optional(opaque<(value: unknown) => string>()),
  valueFormat: Schema.optional(opaque<(value: number) => string>()),
  tickFormat: Schema.optional(opaque<(value: number) => string>()),
  className: Schema.optional(Schema.String),
  barCategoryGap: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  maxBarSize: Schema.optional(Schema.Number),
  allowDecimals: Schema.optional(Schema.Boolean),
  yAxisHeadroom: Schema.optional(Schema.Number),
  orientation: Schema.optional(Schema.Literals(['horizontal', 'vertical'])),
  yAxisWidth: Schema.optional(Schema.Number),
  customTick: Schema.optional(opaque<CustomTick>()),
  margin: Schema.optional(
    Schema.Struct({
      left: Schema.optional(Schema.Number),
      right: Schema.optional(Schema.Number),
      top: Schema.optional(Schema.Number),
      bottom: Schema.optional(Schema.Number),
    }),
  ),
  tooltipContent: Schema.optional(opaque<CustomTooltip>()),
  style: Schema.optional(opaque<Readonly<Record<string, string>>>()),
  tooltipMinWidth: Schema.optional(Schema.String),
  stacked: Schema.optional(Schema.Boolean),
})
export type StackedBarChartProps = typeof StackedBarChartProps.Type

const stackedRadius =
  (count: number, vertical: boolean, stacked: boolean) =>
  (index: number): Radius => {
    const isFirst = index === 0
    const isLast = index === count - 1
    if (count === 1) {
      return [4, 4, 4, 4]
    }
    // Grouped: every bar is its own bar, so each one rounds its own data end.
    if (!stacked) {
      return vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]
    }
    if (vertical) {
      if (isFirst) {
        return [4, 0, 0, 4]
      }
      return isLast ? [0, 4, 4, 0] : [0, 0, 0, 0]
    }
    if (isFirst) {
      return [0, 0, 4, 4]
    }
    return isLast ? [4, 4, 0, 0] : [0, 0, 0, 0]
  }

const specOf = (props: StackedBarChartProps): BarChartSpec => {
  const vertical = props.orientation === 'vertical'
  const stacked = props.stacked ?? true
  const valueFormat = props.valueFormat ?? defaultValueFormat
  const base = vertical
    ? { left: props.customTick ? 150 : 0, right: 12, top: 20, bottom: 20 }
    : { left: 12, right: 12, top: 20, bottom: 20 }
  const margin = props.margin ? { ...base, ...definedOnly(props.margin) } : base
  return {
    id: props.id,
    data: props.data,
    xDataKey: props.xDataKey,
    yDataKeys: props.yDataKeys,
    config: props.config,
    showGrid: props.showGrid ?? true,
    showLegend: props.showLegend ?? true,
    className: props.className,
    style: props.style,
    vertical,
    stacked,
    barCategoryGap: props.barCategoryGap ?? '10%',
    maxBarSize: props.maxBarSize ?? 50,
    allowDecimals: props.allowDecimals ?? true,
    yAxisHeadroom: props.yAxisHeadroom,
    labelFormat: props.labelFormat ?? ((value) => String(value)),
    valueFormat,
    tickFormat: props.tickFormat ?? valueFormat,
    radius: stackedRadius(props.yDataKeys.length, vertical, stacked),
    margin,
    yAxisWidth: props.yAxisWidth ?? 120,
    everyCategory: vertical,
    customTick: props.customTick,
    tooltipContent: props.tooltipContent,
    tooltipMinWidth: props.tooltipMinWidth ?? 'min-w-64',
  }
}

// A margin key left undefined must not wipe the default, as `{ ...default, ...margin }` would not in React either.
const definedOnly = (margin: NonNullable<StackedBarChartProps['margin']>) => {
  const out: { left?: number; right?: number; top?: number; bottom?: number } = {}
  if (margin.left !== undefined) {
    out.left = margin.left
  }
  if (margin.right !== undefined) {
    out.right = margin.right
  }
  if (margin.top !== undefined) {
    out.top = margin.top
  }
  if (margin.bottom !== undefined) {
    out.bottom = margin.bottom
  }
  return out
}

// Call: `StackedBarChart(h, { key?, props: { id, data, xDataKey, yDataKeys, config, orientation?, stacked?, labelFormat?, valueFormat?, tickFormat?, yAxisWidth?, customTick?, tooltipContent?, margin?, style?, ... } })`.
// `id` replaces useId and must be unique per chart on a page. `style` is an inline-style object. `customTick(h, { x, y, index, payload: { value }, textAnchor })` and `tooltipContent(h, { active, payload, label, config })` are view functions returning markup, replacing the React elements.
export const StackedBarChart = Html.component({
  name: 'UiStackedBarChart',
  props: StackedBarChartProps,
  model: BarChartModel,
  message: BarChartMessage,
}).make({
  init: barChartInit,
  update: {
    MeasuredChart: ($, { width, height }) => $.evolve({ width, height }),
    MovedPointer: ($, { index, x, y }) => $.evolve({ index, x, y }),
    LeftChart: ($) => $.evolve({ index: -1 }),
  },
  view: (h, model) => drawBarChart(h, model, specOf(h.props)),
})
