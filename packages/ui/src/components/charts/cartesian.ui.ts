import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { ChartContainer, ChartLegendContent, ChartTooltipContent, type ChartConfigUi } from '../chart.ui'

// recharts has no vanilla core, so the cartesian charts (line, area, bar) are drawn here: scales, ticks, curves, the SVG
// layers with recharts' class names (the container's Tailwind selectors key on them), the tooltip and the legend.

export type ChartKind = 'line' | 'area' | 'bar'
export type ChartRow = Readonly<Record<string, unknown>>

const MARGIN = { line: { top: 5, right: 12, bottom: 5, left: 12 }, bar: { top: 20, right: 12, bottom: 20, left: 12 } }
const X_AXIS_HEIGHT = 30
const Y_AXIS_WIDTH = 60
const LEGEND_HEIGHT = 28
const TOOLTIP_WIDTH = 256
const TICK_SIZE = 6
const TICK_CHAR_WIDTH = 6.5

export const defaultDateFormat = (value: unknown): string => {
  const [year, month, day] = String(value).split('-').map(Number)
  return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

export const defaultValueFormat = (value: number): string => value.toLocaleString()

// ---------------------------------------------------------------------------
// Ticks and scales
// ---------------------------------------------------------------------------

const roundTo = (value: number) => Math.round(value * 1e10) / 1e10

// recharts' nice ticks: the step is the rough step rounded up to a multiple of 0.05 of its power of ten.
export const niceTicks = (min: number, max: number, count: number, allowDecimals: boolean): ReadonlyArray<number> => {
  const top = max > min ? max : min + 1
  const rough = (top - min) / (count - 1)
  const digits = Math.floor(Math.log10(rough)) + 1
  const ratio = rough / 10 ** digits
  const stepped = Math.ceil(roundTo(ratio / 0.05)) * 0.05 * 10 ** digits
  const step = allowDecimals ? stepped : Math.max(1, Math.ceil(stepped))
  const start = Math.floor(min / step) * step
  const ticks: Array<number> = [roundTo(start)]
  while ((ticks[ticks.length - 1] ?? start) < top - 1e-9) {
    ticks.push(roundTo(start + ticks.length * step))
  }
  return ticks
}

const numberOf = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

// `preserveEnd` with a minimum gap: walk from the last label and keep one when it clears the previous kept one.
export const visibleTicks = (xs: ReadonlyArray<number>, labels: ReadonlyArray<string>, minGap: number) => {
  const kept: Array<number> = []
  let edge = Number.POSITIVE_INFINITY
  for (let i = xs.length - 1; i >= 0; i--) {
    const x = xs[i] ?? 0
    const half = ((labels[i]?.length ?? 0) * TICK_CHAR_WIDTH) / 2
    if (x + half + minGap <= edge) {
      kept.push(i)
      edge = x - half
    }
  }
  return kept.reverse()
}

// ---------------------------------------------------------------------------
// Curves (d3-shape's curves, which recharts uses)
// ---------------------------------------------------------------------------

type Point = readonly [number, number]

const fmt = (n: number) => String(Math.round(n * 100) / 100)
const pt = ([x, y]: Point) => `${fmt(x)},${fmt(y)}`
const sign = (x: number) => (x < 0 ? -1 : 1)

const naturalControls = (x: ReadonlyArray<number>): readonly [Array<number>, Array<number>] => {
  const n = x.length - 1
  const a: Array<number> = new Array(n).fill(0)
  const b: Array<number> = new Array(n).fill(0)
  const r: Array<number> = new Array(n).fill(0)
  a[0] = 0
  b[0] = 2
  r[0] = (x[0] ?? 0) + 2 * (x[1] ?? 0)
  for (let i = 1; i < n - 1; ++i) {
    a[i] = 1
    b[i] = 4
    r[i] = 4 * (x[i] ?? 0) + 2 * (x[i + 1] ?? 0)
  }
  a[n - 1] = 2
  b[n - 1] = 7
  r[n - 1] = 8 * (x[n - 1] ?? 0) + (x[n] ?? 0)
  for (let i = 1; i < n; ++i) {
    const m = (a[i] ?? 0) / (b[i - 1] ?? 1)
    b[i] = (b[i] ?? 0) - m
    r[i] = (r[i] ?? 0) - m * (r[i - 1] ?? 0)
  }
  a[n - 1] = (r[n - 1] ?? 0) / (b[n - 1] ?? 1)
  for (let i = n - 2; i >= 0; --i) {
    a[i] = ((r[i] ?? 0) - (a[i + 1] ?? 0)) / (b[i] ?? 1)
  }
  b[n - 1] = ((x[n] ?? 0) + (a[n - 1] ?? 0)) / 2
  for (let i = 0; i < n - 1; ++i) {
    b[i] = 2 * (x[i + 1] ?? 0) - (a[i + 1] ?? 0)
  }
  return [a, b]
}

const linearSegments = (points: ReadonlyArray<Point>) =>
  points
    .slice(1)
    .map((p) => `L${pt(p)}`)
    .join('')

const naturalSegments = (points: ReadonlyArray<Point>) => {
  if (points.length < 3) {
    return linearSegments(points)
  }
  const [ax, bx] = naturalControls(points.map(([x]) => x))
  const [ay, by] = naturalControls(points.map(([, y]) => y))
  return points
    .slice(1)
    .map((p, i) => `C${fmt(ax[i] ?? 0)},${fmt(ay[i] ?? 0)},${fmt(bx[i] ?? 0)},${fmt(by[i] ?? 0)},${pt(p)}`)
    .join('')
}

const slope3 = (p0: Point, p1: Point, p2: Point) => {
  const h0 = p1[0] - p0[0]
  const h1 = p2[0] - p1[0]
  const s0 = (p1[1] - p0[1]) / (h0 || (h1 < 0 ? -0 : 0))
  const s1 = (p2[1] - p1[1]) / (h1 || (h0 < 0 ? -0 : 0))
  const p = (s0 * h1 + s1 * h0) / (h0 + h1)
  return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0
}

const slope2 = (p0: Point, p1: Point, t: number) => {
  const h = p1[0] - p0[0]
  return h ? ((3 * (p1[1] - p0[1])) / h - t) / 2 : t
}

const monotoneSegments = (points: ReadonlyArray<Point>) => {
  const n = points.length
  if (n < 3) {
    return linearSegments(points)
  }
  const tangents: Array<number> = new Array(n).fill(0)
  for (let i = 1; i < n - 1; i++) {
    tangents[i] = slope3(points[i - 1] ?? [0, 0], points[i] ?? [0, 0], points[i + 1] ?? [0, 0])
  }
  tangents[0] = slope2(points[0] ?? [0, 0], points[1] ?? [0, 0], tangents[1] ?? 0)
  tangents[n - 1] = slope2(points[n - 2] ?? [0, 0], points[n - 1] ?? [0, 0], tangents[n - 2] ?? 0)
  return points
    .slice(1)
    .map((p, i) => {
      const p0 = points[i] ?? [0, 0]
      const dx = (p[0] - p0[0]) / 3
      const t0 = tangents[i] ?? 0
      const t1 = tangents[i + 1] ?? 0
      return `C${fmt(p0[0] + dx)},${fmt(p0[1] + dx * t0)},${fmt(p[0] - dx)},${fmt(p[1] - dx * t1)},${pt(p)}`
    })
    .join('')
}

const stepSegments = (points: ReadonlyArray<Point>, t: number) =>
  points
    .slice(1)
    .map((p, i) => {
      const p0 = points[i] ?? [0, 0]
      const mid = p0[0] + (p[0] - p0[0]) * t
      return `L${fmt(mid)},${fmt(p0[1])}L${fmt(mid)},${fmt(p[1])}L${pt(p)}`
    })
    .join('')

// The path commands after the first point's `M`. Curve types that are not drawn here fall back to linear.
export const curveSegments = (type: string, points: ReadonlyArray<Point>): string => {
  switch (type) {
    case 'natural':
      return naturalSegments(points)
    case 'monotone':
    case 'monotoneX':
      return monotoneSegments(points)
    case 'step':
      return stepSegments(points, 0.5)
    case 'stepBefore':
      return stepSegments(points, 0)
    case 'stepAfter':
      return stepSegments(points, 1)
    default:
      return linearSegments(points)
  }
}

const linePath = (type: string, points: ReadonlyArray<Point>) => {
  const first = points[0]
  return first === undefined ? '' : `M${pt(first)}${curveSegments(type, points)}`
}

const areaPath = (type: string, top: ReadonlyArray<Point>, base: ReadonlyArray<Point>) => {
  const first = top[0]
  const reversed = [...base].reverse()
  const baseStart = reversed[0]
  if (first === undefined || baseStart === undefined) {
    return ''
  }
  return `M${pt(first)}${curveSegments(type, top)}L${pt(baseStart)}${curveSegments(type, reversed)}Z`
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

export const ChartProps = Schema.Struct({
  // Replaces React's useId: it keys the `--color-*` variables, so two charts on a page need two ids.
  id: Schema.String,
  data: opaque<ReadonlyArray<ChartRow>>(),
  xDataKey: Schema.String,
  yDataKeys: Schema.Array(Schema.String),
  config: opaque<ChartConfigUi>(),
  showGrid: Schema.optional(Schema.Boolean),
  showLegend: Schema.optional(Schema.Boolean),
  dateFormat: Schema.optional(opaque<(value: unknown) => string>()),
  valueFormat: Schema.optional(opaque<(value: number) => string>()),
  tickFormat: Schema.optional(opaque<(value: number) => string>()),
  className: Schema.optional(Schema.String),
  lineType: Schema.optional(Schema.String),
  showDots: Schema.optional(Schema.Boolean),
  stacked: Schema.optional(Schema.Boolean),
  roundedBars: Schema.optional(Schema.Boolean),
  barCategoryGap: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  maxBarSize: Schema.optional(Schema.Number),
  allowDecimals: Schema.optional(Schema.Boolean),
  yAxisHeadroom: Schema.optional(Schema.Number),
})
export type ChartProps = typeof ChartProps.Type

interface Series {
  readonly key: string
  readonly top: ReadonlyArray<Point>
  readonly base: ReadonlyArray<Point>
}

interface Layout {
  readonly plot: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }
  readonly margin: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
  readonly yTicks: ReadonlyArray<{ readonly y: number; readonly label: string }>
  readonly xTicks: ReadonlyArray<{ readonly x: number; readonly label: string }>
  readonly xs: ReadonlyArray<number>
  readonly band: number
  readonly series: ReadonlyArray<Series>
  readonly bars: ReadonlyArray<{ readonly key: string; readonly rows: ReadonlyArray<readonly [number, number, number, number]> }>
}

const gapOf = (gap: string | number, band: number) => {
  if (typeof gap === 'number') {
    return gap
  }
  return gap.endsWith('%') ? (band * Number.parseFloat(gap)) / 100 : Number.parseFloat(gap)
}

const BAR_GAP = 4

export const layoutChart = (kind: ChartKind, props: ChartProps, width: number, height: number): Layout => {
  const margin = kind === 'bar' ? MARGIN.bar : MARGIN.line
  const keys = props.yDataKeys
  const rows = props.data
  const allowDecimals = props.allowDecimals ?? true
  const showLegend = props.showLegend ?? true
  const tickFormat = props.tickFormat ?? props.valueFormat ?? defaultValueFormat
  const dateFormat = props.dateFormat ?? defaultDateFormat

  const stacked = kind === 'area' && props.stacked === true
  const rowMax = (row: ChartRow) =>
    stacked
      ? keys.reduce((sum, key) => sum + numberOf(row[key]), 0)
      : Math.max(0, ...keys.map((key) => numberOf(row[key])))
  const dataMax = Math.max(0, ...rows.map(rowMax))
  const dataMin = Math.min(0, ...rows.flatMap((row) => keys.map((key) => numberOf(row[key]))))
  const domainMax =
    kind === 'bar' && props.yAxisHeadroom && dataMax > 0 ? Math.ceil(dataMax * (1 + props.yAxisHeadroom)) : dataMax
  const ticks = niceTicks(dataMin, domainMax, 5, allowDecimals)
  const d0 = ticks[0] ?? 0
  const d1 = ticks[ticks.length - 1] ?? 1

  const tickLabels = ticks.map((tick) => tickFormat(tick))
  // The line chart's `width="auto"` follows the widest label; the others keep recharts' 60px.
  const yAxisWidth =
    kind === 'line'
      ? Math.ceil(Math.max(0, ...tickLabels.map((label) => label.length)) * TICK_CHAR_WIDTH) + TICK_SIZE + 2
      : Y_AXIS_WIDTH
  const legendHeight = showLegend ? LEGEND_HEIGHT : 0
  const plot = {
    left: margin.left + yAxisWidth,
    right: Math.max(margin.left + yAxisWidth, width - margin.right),
    top: margin.top,
    bottom: Math.max(margin.top, height - margin.bottom - legendHeight - X_AXIS_HEIGHT),
  }
  const plotWidth = plot.right - plot.left
  const plotHeight = plot.bottom - plot.top
  const y = (value: number) => plot.bottom - ((value - d0) / (d1 - d0 || 1)) * plotHeight

  const count = rows.length
  const band = count > 0 ? plotWidth / count : 0
  const xs = rows.map((_, i) => {
    if (kind === 'bar') {
      return plot.left + band * (i + 0.5)
    }
    return count > 1 ? plot.left + (plotWidth * i) / (count - 1) : plot.left + plotWidth / 2
  })

  const labels = rows.map((row) => dateFormat(row[props.xDataKey]))
  const minGap = kind === 'bar' ? 32 : 5
  const xTicks = visibleTicks(xs, labels, minGap).map((i) => ({ x: xs[i] ?? 0, label: labels[i] ?? '' }))

  const running = rows.map(() => 0)
  const series: Array<Series> = []
  if (kind !== 'bar') {
    for (const key of keys) {
      const top: Array<Point> = []
      const base: Array<Point> = []
      rows.forEach((row, i) => {
        const below = stacked ? (running[i] ?? 0) : 0
        const value = numberOf(row[key])
        top.push([xs[i] ?? 0, y(below + value)])
        base.push([xs[i] ?? 0, y(below)])
        if (stacked) {
          running[i] = below + value
        }
      })
      series.push({ key, top, base })
    }
  }

  const gap = gapOf(props.barCategoryGap ?? '10%', band)
  const groupWidth = Math.max(0, band - gap)
  const barSize = Math.min(props.maxBarSize ?? 50, Math.max(0, (groupWidth - BAR_GAP * (keys.length - 1)) / keys.length))
  const used = barSize * keys.length + BAR_GAP * (keys.length - 1)
  const bars =
    kind === 'bar'
      ? keys.map((key, k) => ({
          key,
          rows: rows.map((row, i) => {
            const value = numberOf(row[key])
            const x = plot.left + band * i + (band - used) / 2 + k * (barSize + BAR_GAP)
            const top = y(Math.max(value, 0))
            return [x, top, barSize, Math.abs(y(value) - y(0))] as const
          }),
        }))
      : []

  return {
    plot,
    margin,
    yTicks: ticks.map((tick, i) => ({ y: y(tick), label: tickLabels[i] ?? '' })),
    xTicks,
    xs,
    band,
    series,
    bars,
  }
}

const barPath = ([x, y, w, h]: readonly [number, number, number, number], rounded: boolean) => {
  if (!rounded || h < 1 || w < 8) {
    return `M${fmt(x)},${fmt(y)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z`
  }
  const r = 4
  return `M${fmt(x)},${fmt(y + r)}a${r},${r},0,0,1,${r},${-r}h${fmt(w - 2 * r)}a${r},${r},0,0,1,${r},${r}v${fmt(h - r)}h${fmt(-w)}Z`
}

// ---------------------------------------------------------------------------
// Mount: measures the chart box and follows the pointer
// ---------------------------------------------------------------------------

type ChartSignal =
  | { readonly kind: 'measured'; readonly width: number; readonly height: number }
  | { readonly kind: 'moved'; readonly index: number; readonly x: number; readonly y: number }
  | { readonly kind: 'left' }

export const TrackChart = Mount.makeStream(
  'TrackChart',
  {
    args: {
      left: Schema.Number,
      right: Schema.Number,
      top: Schema.Number,
      bottom: Schema.Number,
      xs: Schema.Array(Schema.Number),
    },
  },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<ChartSignal>(
      Effect.fnUntraced(function* (queue) {
        let area = _args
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
              if (!inside || area.xs.length === 0) {
                Queue.offerUnsafe(queue, { kind: 'left' })
                return
              }
              let index = 0
              area.xs.forEach((px, i) => {
                if (Math.abs(px - x) < Math.abs((area.xs[index] ?? 0) - x)) {
                  index = i
                }
              })
              Queue.offerUnsafe(queue, { kind: 'moved', index, x: area.xs[index] ?? x, y })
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
// Component
// ---------------------------------------------------------------------------

const CartesianMessage = UiSchema.TaggedEnum({
  MeasuredChart: { width: Schema.Number, height: Schema.Number },
  MovedPointer: { index: Schema.Number, x: Schema.Number, y: Schema.Number },
  LeftChart: {},
})

const CartesianModel = Schema.Struct({
  width: Schema.Number,
  height: Schema.Number,
  // -1 when the pointer is outside the plot.
  index: Schema.Number,
  x: Schema.Number,
  y: Schema.Number,
})

const toMessage = (signal: ChartSignal) => {
  switch (signal.kind) {
    case 'measured':
      return CartesianMessage.MeasuredChart({ width: signal.width, height: signal.height })
    case 'moved':
      return CartesianMessage.MovedPointer({ index: signal.index, x: signal.x, y: signal.y })
    default:
      return CartesianMessage.LeftChart()
  }
}

const colorOf = (key: string) => `var(--color-${key})`

// One component per chart kind: `name` is the component's name (it must not collide with another chart's).
export const makeCartesianChart = (name: string, kind: ChartKind) =>
  Html.component({
    name,
    props: ChartProps,
    model: CartesianModel,
    message: CartesianMessage,
  }).make({
    init: () => ({ width: 0, height: 0, index: -1, x: 0, y: 0 }),
    update: {
      MeasuredChart: ($, { width, height }) => $.evolve({ width, height }),
      MovedPointer: ($, { index, x, y }) => $.evolve({ index, x, y }),
      LeftChart: ($) => $.evolve({ index: -1 }),
    },
    view: (h, model) => {
      const props = h.props
      const { width, height } = model
      const dateFormat = props.dateFormat ?? defaultDateFormat
      const valueFormat = props.valueFormat ?? defaultValueFormat
      const layout = layoutChart(kind, props, width, height)
      const { plot, margin } = layout
      const lineType = props.lineType ?? 'natural'
      const measured = width > 0 && height > 0
      const active = measured && model.index >= 0 && model.index < props.data.length
      const row = active ? props.data[model.index] : undefined
      const activeX = layout.xs[model.index] ?? 0

      const grid =
        (props.showGrid ?? true)
          ? h.g
              .class('recharts-layer recharts-cartesian-grid')
              .children(
                h.g
                  .class('recharts-cartesian-grid-horizontal')
                  .children(
                    layout.yTicks.map((tick, i) =>
                      h.line
                        .key(String(i))
                        .attrs({
                          'stroke-dasharray': '3 3',
                          stroke: '#ccc',
                          fill: 'none',
                          x1: String(plot.left),
                          x2: String(plot.right),
                          y1: String(tick.y),
                          y2: String(tick.y),
                        }),
                    ),
                  ),
              )
          : null

      const xAxis = h.g
        .class('recharts-layer recharts-cartesian-axis recharts-xAxis xAxis')
        .children(
          h.g
            .class('recharts-cartesian-axis-ticks')
            .children(
              layout.xTicks.map((tick, i) =>
                h.g
                  .key(String(i))
                  .class('recharts-layer recharts-cartesian-axis-tick')
                  .children(
                    h.svgText
                      .attrs({
                        x: String(tick.x),
                        y: String(plot.bottom + TICK_SIZE + 10),
                        'text-anchor': 'middle',
                        stroke: 'none',
                        fill: '#666',
                      })
                      .class('recharts-text recharts-cartesian-axis-tick-value')
                      .children(h.tspan.attrs({ x: String(tick.x), dy: '0.71em' }).children(tick.label)),
                  ),
              ),
            ),
        )

      const yAxis = h.g
        .class('recharts-layer recharts-cartesian-axis recharts-yAxis yAxis')
        .children(
          h.g
            .class('recharts-cartesian-axis-ticks')
            .children(
              layout.yTicks.map((tick, i) =>
                h.g
                  .key(String(i))
                  .class('recharts-layer recharts-cartesian-axis-tick')
                  .children(
                    h.svgText
                      .attrs({
                        x: String(plot.left - TICK_SIZE - 2),
                        y: String(tick.y),
                        'text-anchor': 'end',
                        stroke: 'none',
                        fill: '#666',
                      })
                      .class('recharts-text recharts-cartesian-axis-tick-value')
                      .children(h.tspan.attrs({ x: String(plot.left - TICK_SIZE - 2), dy: '0.355em' }).children(tick.label)),
                  ),
              ),
            ),
        )

      const cursor = () => {
        if (!active) {
          return null
        }
        if (kind === 'bar') {
          return h.path
            .class('recharts-rectangle recharts-tooltip-cursor')
            .attrs({
              fill: '#ccc',
              'fill-opacity': '0.3',
              stroke: 'none',
              'pointer-events': 'none',
              d: `M${fmt(plot.left + layout.band * model.index)},${plot.top}h${fmt(layout.band)}v${fmt(plot.bottom - plot.top)}h${fmt(-layout.band)}Z`,
            })
        }
        return h.path
          .class('recharts-curve recharts-tooltip-cursor')
          .attrs({
            stroke: '#ccc',
            fill: 'none',
            'pointer-events': 'none',
            d: `M${fmt(activeX)},${plot.top}L${fmt(activeX)},${plot.bottom}`,
          })
      }

      const lineLayers = layout.series.map((series) =>
        h.g
          .key(series.key)
          .class('recharts-layer recharts-line')
          .children(
            h.path
              .class('recharts-curve recharts-line-curve')
              .attrs({
                stroke: colorOf(series.key),
                'stroke-width': '2',
                fill: 'none',
                d: linePath(lineType, series.top),
              }),
            props.showDots === true
              ? h.g
                  .class('recharts-layer recharts-line-dots')
                  .children(
                    series.top.map(([cx, cy], i) =>
                      h.circle
                        .key(String(i))
                        .class('recharts-dot recharts-line-dot')
                        .attrs({ r: '3', 'stroke-width': '0', fill: colorOf(series.key), cx: String(cx), cy: String(cy) }),
                    ),
                  )
              : null,
          ),
      )

      const areaLayers = layout.series.map((series) =>
        h.g
          .key(series.key)
          .class('recharts-layer recharts-area')
          .children(
            h.g
              .class('recharts-layer')
              .children(
                h.path
                  .class('recharts-curve recharts-area-area')
                  .attrs({
                    stroke: 'none',
                    fill: colorOf(series.key),
                    'fill-opacity': '0.6',
                    d: areaPath(lineType, series.top, series.base),
                  }),
                h.path
                  .class('recharts-curve recharts-area-curve')
                  .attrs({ stroke: colorOf(series.key), fill: 'none', d: linePath(lineType, series.top) }),
              ),
          ),
      )

      const barLayers = layout.bars.map((bar) =>
        h.g
          .key(bar.key)
          .class('recharts-layer recharts-bar')
          .children(
            h.g
              .class('recharts-layer recharts-bar-rectangles')
              .children(
                bar.rows.map((rect, i) =>
                  h.g
                    .key(String(i))
                    .class('recharts-layer recharts-bar-rectangle')
                    .children(
                      h.path
                        .class('recharts-rectangle')
                        .attrs({ fill: colorOf(bar.key), d: barPath(rect, props.roundedBars === true) }),
                    ),
                ),
              ),
          ),
      )

      const activeDots = () => {
        if (!active || kind === 'bar') {
          return null
        }
        return h.g
          .class('recharts-layer')
          .children(
            layout.series.map((series) =>
              h.circle
                .key(series.key)
                .class('recharts-dot recharts-line-active-dot')
                .attrs({
                  r: '4',
                  stroke: '#fff',
                  'stroke-width': '2',
                  fill: colorOf(series.key),
                  cx: String(series.top[model.index]?.[0] ?? 0),
                  cy: String(series.top[model.index]?.[1] ?? 0),
                }),
            ),
          )
      }

      const payload = props.yDataKeys.map((key) => ({
        dataKey: key,
        name: key,
        value: row === undefined ? null : (numberOf(row[key]) as number),
        color: colorOf(key),
        stroke: colorOf(key),
        fill: colorOf(key),
      }))
      const flip = model.x + 10 + TOOLTIP_WIDTH > width
      const tooltipX = Math.max(0, flip ? activeX - 10 - TOOLTIP_WIDTH : activeX + 10)
      const tooltipHeight = 34 + 16 * props.yDataKeys.length
      const tooltipY = Math.max(0, Math.min(model.y + 10, height - tooltipHeight))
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
        .children(
          row === undefined
            ? null
            : ChartTooltipContent(h, {
                config: props.config,
                active: true,
                payload,
                label: row[props.xDataKey],
                class: 'min-w-64',
                hideLabel: false,
                labelFormatter: (label) => dateFormat(label),
                valueFormatter: valueFormat,
                indicator: 'dot',
              }),
        )

      const legend =
        (props.showLegend ?? true) && measured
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
                  config: props.config,
                  payload: props.yDataKeys.map((key) => ({ dataKey: key, value: key, color: colorOf(key) })),
                }),
              )
          : null

      const surface = measured
        ? h.svg
            .class('recharts-surface')
            .attrs({ width: String(width), height: String(height), viewBox: `0 0 ${width} ${height}` })
            .style({ width: '100%', height: '100%' })
            .children(
              grid,
              kind === 'bar' ? cursor() : null,
              kind === 'line' ? lineLayers : null,
              kind === 'area' ? areaLayers : null,
              barLayers,
              kind === 'bar' ? null : cursor(),
              activeDots(),
              xAxis,
              yAxis,
            )
        : null

      return ChartContainer(h, {
        id: props.id,
        config: props.config,
        class: cn(props.className, 'min-h-[100px]'),
        children: [
          h.div
            .class('recharts-wrapper')
            .style({ position: 'relative', cursor: 'default', width: `${width}px`, height: `${height}px` })
            .onMount(
              TrackChart({ left: plot.left, right: plot.right, top: plot.top, bottom: plot.bottom, xs: layout.xs }).pipe(
                Mount.map(toMessage),
              ),
            )
            .children(surface, legend, tooltip),
        ],
      })
    },
  })

