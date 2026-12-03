import { Mount, UiSchema, type View } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { getTicks } from 'recharts/es6/cartesian/getTicks'
import { getStringSize } from 'recharts/es6/util/DOMUtils'
import { reduceCSSCalc } from 'recharts/es6/util/ReduceCSSCalc'
import { getNiceTickValues, getTickValuesFixedDomain } from 'recharts/es6/util/scale/getNiceTickValues'
import { getTooltipTranslate } from 'recharts/es6/util/tooltip/translate'

import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { ChartContainer, type ChartConfigUi } from '../chart.ui'

export interface ScatterDataPoint {
  x: number
  y: number
  label: string
  /** Stable identity for highlight matching (`highlightedId`); falls back to `label`. */
  id?: string
  [key: string]: unknown
}

/**
 * An outlier point the chart pins at a domain edge as a triangle; the tooltip
 * reports the real `y`. `edge` says which side the point's SELECTION rule
 * (e.g. an outlier fence) put it on — callers should set it, because the
 * point's real y is not always outside the plotted domain (a rounded-up
 * domain top can sit above a fence), so inferring the side from `yDomain`
 * alone can pin a high outlier at the bottom.
 */
export type ScatterEdgeMarker = ScatterDataPoint & { edge?: 'top' | 'bottom' }

export interface ScatterTrendLine {
  slope: number
  intercept: number
  label?: string
}

export type TrendSegment = readonly [{ x: number; y: number }, { x: number; y: number }]

/**
 * Computes the two segments needed to render a trend line fit (y = slope * x
 * + intercept) over the plotted points:
 *
 * - `line`: the drawn segment. Its endpoints deliberately overshoot the data
 *   on both sides so that, clipped to the plot area (`ifOverflow="hidden"`),
 *   the line always spans the full chart width — the axis domains extend
 *   beyond the data (recharts "nice" ticks start numeric axes at 0 and round
 *   the max up), so segment endpoints at the data extremes leave gaps.
 * - `labelAnchor`: an invisible segment across the data's x-range with y
 *   clamped into the data's y-range, used only to position the label. Without
 *   it the label would anchor to the overshot (clipped-away) endpoints and
 *   float outside the visible chart.
 */
export function computeTrendSegments(
  trendLine: ScatterTrendLine,
  data: ScatterDataPoint[]
): { line: TrendSegment; labelAnchor: TrendSegment } | null {
  if (data.length === 0) return null

  const xs = data.map((point) => point.x)
  const ys = data.map((point) => point.y)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const yAt = (x: number) => trendLine.slope * x + trendLine.intercept

  // The default numeric domain is [0, niceCeil(dataMax)]; overshooting by a
  // couple of domain-widths comfortably covers it, and clipping trims the
  // excess exactly at the plot edges.
  const overshoot = 2 * Math.max(maxX - minX, Math.abs(maxX), Math.abs(minX), 1)
  const lineStartX = Math.min(minX, 0) - overshoot
  const lineEndX = maxX + overshoot

  const clampY = (y: number) => Math.min(Math.max(y, Math.min(minY, 0)), maxY)

  return {
    line: [
      { x: lineStartX, y: yAt(lineStartX) },
      { x: lineEndX, y: yAt(lineEndX) }
    ],
    labelAnchor: [
      { x: minX, y: clampY(yAt(minX)) },
      { x: maxX, y: clampY(yAt(maxX)) }
    ]
  }
}

export const MAX_POINT_LABELS = 16

export const pointKey = (point: ScatterDataPoint) => point.id ?? point.label

export const EDGE_TRIANGLE_HALF = 6

export const POINT_LABEL_FONT_SIZE = 11
/** Mono glyph advance at 11px, rounded up — measurement, not styling. */
export const POINT_LABEL_CHAR_WIDTH = 6.8
export const POINT_LABEL_MAX_CHARS = 18
/** Gap between a label's text box and the dot edge / a neighbouring label. */
export const POINT_LABEL_GAP = 4
/** Descent allowance under the baseline at 11px. */
export const POINT_LABEL_DESCENT = 3
/**
 * Below this plot width even a few point names cannot be kept apart, so
 * labels are skipped entirely and the tooltip carries identity — a label that
 * cannot be placed is dropped, not smeared over its neighbours. ~two
 * truncated mono labels side by side.
 */
export const POINT_LABEL_MIN_PLOT_WIDTH = 300
/** recharts' fixed symbol area (px²) when no ZAxis rides the chart. */
export const DEFAULT_SYMBOL_AREA = 64

export interface LabelRect {
  left: number
  right: number
  top: number
  bottom: number
}

export const rectsIntersect = (a: LabelRect, b: LabelRect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/** Candidate slots per label, in preference order: near rows first. */
export const POINT_LABEL_SLOTS: ReadonlyArray<{ above: boolean; row: number }> = [
  { above: true, row: 0 },
  { above: false, row: 0 },
  { above: true, row: 1 },
  { above: false, row: 1 }
]

type Domain = readonly [number, number]
type PinnedMarker = ScatterDataPoint & { trueY: number; clampedTo: 'top' | 'bottom' }
export type ScatterTooltipExtra = <Msg>(h: Html.H<Msg>, point: ScatterDataPoint) => View.Input<Msg>

const X_AXIS_HEIGHT = 30
const Y_AXIS_WIDTH = 60
const Y_AXIS_WIDTH_WITH_TITLE = 76
const TICK_COUNT = 5
const TICK_SIZE = 6
const X_TICK_MARGIN = 10
const Y_TICK_MARGIN = 2
const MIN_TICK_GAP = 5
// The axis ticks are `text-xs` text; recharts reads this from the first tick's computed style.
const TICK_FONT_SIZE = '12px'
const TICK_FILL = '#666'
const LABEL_FILL = '#808080'
const GRID_STROKE = '#ccc'
const TOOLTIP_OFFSET = 10
const TOOLTIP_TRANSITION = 'transform 400ms ease'
const BREAKING_SPACES = /[ \f\n\r\t\v\u2028\u2029]+/
// Recharts' z-index layers, in the order its svg holds them.
const Z_LAYERS = [-100, -50, 100, 200, 300, 400, 500, 600, 1000, 1100, 1200, 2000] as const

const SeriesName = Schema.Literals(['points', 'markers'])

export const ScatterChartProps = Schema.Struct({
  // Replaces `useId` in the chart container; also names the clip path.
  id: Schema.String,
  data: opaque<ScatterDataPoint[]>(),
  config: opaque<ChartConfigUi>(),
  showGrid: Schema.optional(Schema.Boolean),
  className: Schema.optional(Schema.String),
  allowDecimals: Schema.optional(Schema.Boolean),
  seriesKey: Schema.optional(Schema.String),
  xLabel: Schema.optional(Schema.String),
  yLabel: Schema.optional(Schema.String),
  xFormatter: Schema.optional(opaque<(value: number) => string>()),
  yFormatter: Schema.optional(opaque<(value: number) => string>()),
  xTickFormatter: Schema.optional(opaque<(value: number) => string>()),
  yTickFormatter: Schema.optional(opaque<(value: number) => string>()),
  sizeKey: Schema.optional(Schema.String),
  sizeRange: Schema.optional(Schema.Tuple([Schema.Number, Schema.Number])),
  pointFill: Schema.optional(opaque<(point: ScatterDataPoint) => string | undefined>()),
  yDomain: Schema.optional(Schema.Tuple([Schema.Number, Schema.Number])),
  showZeroLine: Schema.optional(Schema.Boolean),
  edgeMarkers: Schema.optional(opaque<ScatterEdgeMarker[]>()),
  tooltipExtra: Schema.optional(opaque<ScatterTooltipExtra>()),
  trendLine: Schema.optional(opaque<ScatterTrendLine>()),
  showAxisTitles: Schema.optional(Schema.Boolean),
  showPointLabels: Schema.optional(Schema.Boolean),
  highlightedId: Schema.optional(Schema.NullOr(Schema.String)),
  // Recharts gave the points `cursor-pointer` when `onPointClick` was passed; a callback cannot be seen from here.
  clickable: Schema.optional(Schema.Boolean),
  margin: Schema.optional(
    Schema.Struct({
      left: Schema.optional(Schema.Number),
      right: Schema.optional(Schema.Number),
      top: Schema.optional(Schema.Number),
      bottom: Schema.optional(Schema.Number),
    }),
  ),
  style: Schema.optional(opaque<Html.Style>()),
})
export type ScatterChartProps = typeof ScatterChartProps.Type

export const ScatterChartEvents = UiSchema.TaggedEnum({ Picked: { point: opaque<ScatterDataPoint>() } })

const ScatterChartMessage = UiSchema.TaggedEnum({
  ResizedContainer: { width: Schema.Number, height: Schema.Number },
  EnteredPoint: { series: SeriesName, index: Schema.Number },
  LeftPoint: {},
  ClickedPoint: { series: SeriesName, index: Schema.Number },
  ResizedTooltip: { width: Schema.Number, height: Schema.Number },
  PressedEscape: {},
})

const ScatterChartModel = Schema.Struct({
  width: Schema.Number,
  height: Schema.Number,
  active: Schema.NullOr(Schema.Struct({ series: SeriesName, index: Schema.Number })),
  tooltipWidth: Schema.Number,
  tooltipHeight: Schema.Number,
  dismissed: Schema.Boolean,
})

interface Size {
  readonly width: number
  readonly height: number
}

// The responsive container's box: the wrapper sits in a 0 by 0 div inside it, as recharts' ResponsiveContainer draws it.
export const ObserveChartSize = Mount.makeStream('ObserveChartSize', {}, (node: HTMLElement) =>
  Stream.callback<Size>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const target = node.parentElement?.parentElement ?? null
        if (target === null || typeof ResizeObserver === 'undefined') {
          return () => undefined
        }
        const send = (width: number, height: number) => {
          Queue.offerUnsafe(queue, { width: Math.round(width), height: Math.round(height) })
        }
        const rect = target.getBoundingClientRect()
        send(rect.width, rect.height)
        const observer = new ResizeObserver((entries) => {
          const entry = entries[0]
          if (entry !== undefined) {
            send(entry.contentRect.width, entry.contentRect.height)
          }
        })
        observer.observe(target)
        return () => observer.disconnect()
      }),
      (stop) => Effect.sync(stop),
    ),
  ),
)

// The tooltip wrapper's box, read again when what it shows changes (recharts' `useElementOffset`).
export const ObserveTooltipBox = Mount.makeStream(
  'ObserveTooltipBox',
  { args: { signature: Schema.String } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<Size>(
      Effect.fnUntraced(function* (queue) {
        const read = () => {
          const rect = node.getBoundingClientRect()
          Queue.offerUnsafe(queue, { width: rect.width, height: rect.height })
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            if (typeof ResizeObserver === 'undefined') {
              return undefined
            }
            const observer = new ResizeObserver(read)
            observer.observe(node)
            return observer
          }),
          (observer) => Effect.sync(() => observer?.disconnect()),
        )
        yield* Stream.runForEach(changes, () => Effect.sync(read)).pipe(Effect.forkScoped)
      }),
    ),
)

// ---------------------------------------------------------------------------
// Geometry: what recharts computed for this chart
// ---------------------------------------------------------------------------

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// d3's linear scale: a degenerate domain maps to the middle of the range.
const linearScale = (domain: Domain, range: Domain) => {
  const span = domain[1] - domain[0]
  return (value: number) => {
    const t = span === 0 ? 0.5 : (value - domain[0]) / span
    return range[0] * (1 - t) + range[1] * t
  }
}

interface AxisTick {
  readonly coordinate: number
  readonly value: number
  readonly index: number
  readonly offset: number
}

interface AxisModel {
  readonly scale: (value: number) => number
  readonly ticks: AxisTick[]
  readonly range: Domain
}

// A numeric axis: the data's extent merged with the user's domain (default `[0, 'auto']`), then nice ticks, which may widen it.
const buildAxis = (
  values: number[],
  userDomain: Domain | undefined,
  allowDecimals: boolean,
  range: Domain,
): AxisModel => {
  if (values.length === 0) {
    return { scale: linearScale([0, 1], range), ticks: [], range }
  }
  const dataMin = Math.min(...values)
  const dataMax = Math.max(...values)
  const candidate: Domain = userDomain ?? [0, dataMax]
  const extended: Domain = [Math.min(candidate[0], dataMin), Math.max(candidate[1], dataMax)]
  const tickValues =
    userDomain === undefined
      ? getNiceTickValues(extended, TICK_COUNT, allowDecimals, 'adaptive')
      : getTickValuesFixedDomain(extended, TICK_COUNT, allowDecimals, 'adaptive')
  const first = tickValues[0]
  const last = tickValues[tickValues.length - 1]
  const domain: Domain =
    first === undefined || last === undefined
      ? extended
      : [Math.min(extended[0], first), Math.max(extended[1], last)]
  const scale = linearScale(domain, range)
  return {
    scale,
    range,
    ticks: tickValues.map((value, index) => ({ coordinate: scale(value), value, index, offset: 0 })),
  }
}

const isInRange = (axis: AxisModel, coordinate: number) =>
  coordinate >= Math.min(axis.range[0], axis.range[1]) && coordinate <= Math.max(axis.range[0], axis.range[1])

// What the Scatter's pinned edge markers are: the real value rides along as `trueY`.
export const pinEdgeMarkers = (
  yDomain: Domain | undefined,
  edgeMarkers: ScatterEdgeMarker[] | undefined,
): PinnedMarker[] | null =>
  yDomain !== undefined && edgeMarkers !== undefined && edgeMarkers.length > 0
    ? edgeMarkers.map((point) => {
        const edge = point.edge ?? (point.y > yDomain[1] ? 'top' : 'bottom')
        return {
          ...point,
          y: edge === 'top' ? yDomain[1] : yDomain[0],
          trueY: point.y,
          clampedTo: edge,
        }
      })
    : null

interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

interface PlottedPoint {
  readonly point: ScatterDataPoint
  readonly index: number
  readonly cx: number
  readonly cy: number
  readonly radius: number
}

interface TextLine {
  readonly text: string
  readonly dy: string
}

interface TickLabel {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly lines: TextLine[]
}

interface PointLabel {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly text: string
}

interface AxisLabelSpec {
  readonly x: number
  readonly y: number
  readonly textAnchor: 'start' | 'middle' | 'end'
  readonly dy: string
  readonly angle: number
}

interface ReferenceSegment {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
}

interface VisibleTick {
  readonly coordinate: number
  readonly tickCoord: number
  readonly value: number
}

interface ChartGeometry {
  readonly width: number
  readonly height: number
  readonly plot: Rect
  readonly yAxisX: number
  readonly yAxisWidth: number
  readonly xAxis: AxisModel
  readonly yAxis: AxisModel
  readonly visibleXTicks: VisibleTick[]
  readonly visibleYTicks: VisibleTick[]
  readonly verticalGrid: number[]
  readonly horizontalGrid: number[]
  readonly xTickLabels: TickLabel[]
  readonly yTickLabels: TickLabel[]
  readonly xLabel: AxisLabelSpec
  readonly yLabel: AxisLabelSpec
  readonly points: PlottedPoint[]
  readonly markers: PlottedPoint[]
  readonly pinned: PinnedMarker[] | null
  readonly zeroLine: ReferenceSegment | null
  readonly trendLine: ReferenceSegment | null
  readonly trendAnchor: ReferenceSegment | null
  readonly trendLabel: AxisLabelSpec | null
}

// Recharts' Text wraps a tick at its axis width, measuring each word with the measurement span's default font.
const wrapTick = (content: string, width: number, verticalAnchor: 'start' | 'middle'): TextLine[] => {
  const words = content.split(BREAKING_SPACES).map((word) => ({ word, width: getStringSize(word).width }))
  const spaceWidth = getStringSize('\u00A0').width
  const lines: Array<{ words: string[]; width: number }> = []
  for (const { word, width: wordWidth } of words) {
    const current = lines[lines.length - 1]
    if (current !== undefined && current.width + wordWidth + spaceWidth < width) {
      current.words.push(word)
      current.width += wordWidth + spaceWidth
    } else {
      lines.push({ words: [word], width: wordWidth })
    }
  }
  const startDy =
    verticalAnchor === 'start'
      ? reduceCSSCalc('calc(0.71em)')
      : reduceCSSCalc(`calc(${(lines.length - 1) / 2} * -1em + (0.71em / 2))`)
  return lines.map((line, index) => ({ text: line.words.join(' '), dy: index === 0 ? startDy : '1em' }))
}

const buildGeometry = (props: ScatterChartProps, width: number, height: number): ChartGeometry => {
  const showAxisTitles = props.showAxisTitles ?? false
  const showPointLabels = props.showPointLabels ?? false
  const allowDecimals = props.allowDecimals ?? true
  const xLabelText = props.xLabel ?? 'x'
  const yLabelText = props.yLabel ?? 'y'
  const xFormatter = props.xFormatter ?? ((value: number) => value.toLocaleString())
  const yFormatter = props.yFormatter ?? ((value: number) => value.toLocaleString())
  const xTickFormatter = props.xTickFormatter ?? xFormatter
  const yTickFormatter = props.yTickFormatter ?? yFormatter
  const sizeRange: Domain = props.sizeRange ?? [48, 360]
  const sizeKey = props.sizeKey

  const defaultMargin = {
    left: 12,
    right: showPointLabels ? 32 : 12,
    top: 20,
    bottom: showAxisTitles ? 36 : 20,
  }
  const margin = {
    left: props.margin?.left ?? defaultMargin.left,
    right: props.margin?.right ?? defaultMargin.right,
    top: props.margin?.top ?? defaultMargin.top,
    bottom: props.margin?.bottom ?? defaultMargin.bottom,
  }
  const yAxisWidth = showAxisTitles ? Y_AXIS_WIDTH_WITH_TITLE : Y_AXIS_WIDTH
  const plot: Rect = {
    x: margin.left + yAxisWidth,
    y: margin.top,
    width: width - margin.left - margin.right - yAxisWidth,
    height: height - margin.top - margin.bottom - X_AXIS_HEIGHT,
  }

  const yDomain: Domain | undefined = props.yDomain
  const pinned = pinEdgeMarkers(yDomain, props.edgeMarkers)
  const everyPoint: ScatterDataPoint[] = pinned === null ? props.data : [...props.data, ...pinned]

  const xAxis = buildAxis(
    everyPoint.map((point) => point.x).filter(isFiniteNumber),
    undefined,
    allowDecimals,
    [plot.x, plot.x + plot.width],
  )
  const yAxis = buildAxis(
    everyPoint.map((point) => point.y).filter(isFiniteNumber),
    yDomain,
    allowDecimals,
    [plot.y + plot.height, plot.y],
  )

  const viewBox: Rect = { x: 0, y: 0, width, height }
  const xFormatTick = (value: number) => xTickFormatter(value)
  const yFormatTick = (value: number) => yTickFormatter(value)
  const visible = (
    ticks: AxisTick[],
    orientation: 'bottom' | 'left',
    format: (value: number) => string,
    fontSize: string | undefined,
  ) =>
    getTicks(
      {
        ticks,
        tick: true,
        viewBox,
        minTickGap: MIN_TICK_GAP,
        orientation,
        interval: 'preserveEnd',
        tickFormatter: format,
      },
      fontSize,
      fontSize === undefined ? undefined : 'normal',
    )

  const visibleXTicks = visible(xAxis.ticks, 'bottom', xFormatTick, TICK_FONT_SIZE).map((tick) => ({
    coordinate: tick.coordinate,
    tickCoord: tick.tickCoord ?? tick.coordinate,
    value: tick.value,
  }))
  const visibleYTicks = visible(yAxis.ticks, 'left', yFormatTick, TICK_FONT_SIZE).map((tick) => ({
    coordinate: tick.coordinate,
    tickCoord: tick.tickCoord ?? tick.coordinate,
    value: tick.value,
  }))

  // The grid measures its ticks without the axis' font size, then adds the plot edges when no tick sits on them.
  const gridCoordinates = (
    ticks: AxisTick[],
    orientation: 'bottom' | 'left',
    format: (value: number) => string,
    min: number,
    max: number,
  ) => {
    const coordinates = visible(ticks, orientation, format, undefined).map((tick) => tick.coordinate)
    const withMin = coordinates.includes(min) ? coordinates : [...coordinates, min]
    return withMin.includes(max) ? withMin : [...withMin, max]
  }
  const verticalGrid = gridCoordinates(xAxis.ticks, 'bottom', xFormatTick, plot.x, plot.x + plot.width)
  const horizontalGrid = gridCoordinates(yAxis.ticks, 'left', yFormatTick, plot.y, plot.y + plot.height)

  const xAxisY = plot.y + plot.height
  const xTickLabels = visibleXTicks.map((tick) => ({
    key: `${tick.value}-${tick.coordinate}-${tick.tickCoord}`,
    x: tick.tickCoord,
    y: xAxisY + TICK_SIZE + X_TICK_MARGIN,
    lines: wrapTick(xTickFormatter(tick.value), plot.width, 'start'),
  }))
  const yTickX = margin.left + yAxisWidth - TICK_SIZE - Y_TICK_MARGIN
  const yTickLabels = visibleYTicks.map((tick) => ({
    key: `${tick.value}-${tick.coordinate}-${tick.tickCoord}`,
    x: yTickX,
    y: tick.tickCoord,
    lines: wrapTick(yTickFormatter(tick.value), yAxisWidth, 'middle'),
  }))

  const xLabel: AxisLabelSpec = {
    x: plot.x + plot.width / 2,
    y: xAxisY + X_AXIS_HEIGHT + 24,
    textAnchor: 'middle',
    dy: '0.71em',
    angle: 0,
  }
  const yLabel: AxisLabelSpec = {
    x: margin.left + 5,
    y: plot.y + plot.height / 2,
    textAnchor: 'start',
    dy: '0.355em',
    angle: -90,
  }

  // The z scale spans both scatters on the axis; a falsy or missing value draws at the range minimum.
  const zValues = sizeKey === undefined ? [] : everyPoint.map((point) => Number(point[sizeKey])).filter(isFiniteNumber)
  const zScale =
    zValues.length > 0 ? linearScale([Math.min(...zValues), Math.max(...zValues)], sizeRange) : undefined
  const symbolArea = (point: ScatterDataPoint) => {
    if (sizeKey === undefined) {
      return DEFAULT_SYMBOL_AREA
    }
    const z = Number(point[sizeKey])
    if (!z || !Number.isFinite(z) || zScale === undefined) {
      return sizeRange[0]
    }
    return zScale(z)
  }
  const plotPoints = (source: ScatterDataPoint[]): PlottedPoint[] =>
    source.flatMap((point, index) => {
      if (!isFiniteNumber(point.x) || !isFiniteNumber(point.y)) {
        return []
      }
      return [
        {
          point,
          index,
          cx: xAxis.scale(point.x),
          cy: yAxis.scale(point.y),
          radius: Math.sqrt(Math.max(symbolArea(point), 0) / Math.PI),
        },
      ]
    })

  const zeroCoordinate = yAxis.scale(0)
  const zeroLine: ReferenceSegment | null =
    props.showZeroLine === true && yAxis.ticks.length > 0 && isInRange(yAxis, zeroCoordinate)
      ? { x1: plot.x, y1: zeroCoordinate, x2: plot.x + plot.width, y2: zeroCoordinate }
      : null

  const trendSegments = props.trendLine === undefined ? null : computeTrendSegments(props.trendLine, props.data)
  const segmentOf = (segment: readonly [{ x: number; y: number }, { x: number; y: number }]): ReferenceSegment => ({
    x1: xAxis.scale(segment[0].x),
    y1: yAxis.scale(segment[0].y),
    x2: xAxis.scale(segment[1].x),
    y2: yAxis.scale(segment[1].y),
  })
  const trendLine = trendSegments === null ? null : segmentOf(trendSegments.line)
  const trendAnchor = trendSegments === null ? null : segmentOf(trendSegments.labelAnchor)
  // The label sits inside the right-end corner of the anchor's box.
  const trendLabel: AxisLabelSpec | null =
    props.trendLine?.label !== undefined && trendAnchor !== null
      ? {
          x: Math.min(trendAnchor.x1, trendAnchor.x2) + Math.abs(trendAnchor.x2 - trendAnchor.x1) - 5,
          y:
            props.trendLine.slope >= 0
              ? Math.min(trendAnchor.y1, trendAnchor.y2) + 5
              : Math.min(trendAnchor.y1, trendAnchor.y2) + Math.abs(trendAnchor.y2 - trendAnchor.y1) - 5,
          textAnchor: 'end',
          dy: props.trendLine.slope >= 0 ? reduceCSSCalc('calc(0.71em)') : reduceCSSCalc('calc(0 * -1em)'),
          angle: 0,
        }
      : null

  return {
    width,
    height,
    plot,
    yAxisX: margin.left,
    yAxisWidth,
    xAxis,
    yAxis,
    visibleXTicks,
    visibleYTicks,
    verticalGrid,
    horizontalGrid,
    xTickLabels,
    yTickLabels,
    xLabel,
    yLabel,
    points: plotPoints(props.data),
    markers: pinned === null ? [] : plotPoints(pinned),
    pinned,
    zeroLine,
    trendLine,
    trendAnchor,
    trendLabel,
  }
}

// Direct labels for every point, laid out with collision resolution (the React PointLabelsLayer, as plain data).
const computePointLabels = (props: ScatterChartProps, geometry: ChartGeometry): PointLabel[] => {
  const { plot } = geometry
  if (plot.width < POINT_LABEL_MIN_PLOT_WIDTH) {
    return []
  }
  const dotRects: LabelRect[] = geometry.points.map(({ cx, cy, radius }) => {
    // +2 for the surface-colored ring stroke around each dot.
    const r = radius + 2
    return { left: cx - r, right: cx + r, top: cy - r, bottom: cy + r }
  })
  // Pinned edge-marker triangles are obstacles too.
  const triangleRects: LabelRect[] = geometry.markers.map(({ point, cx, cy }) => {
    const up = (point as PinnedMarker).clampedTo !== 'bottom'
    return {
      left: cx - EDGE_TRIANGLE_HALF,
      right: cx + EDGE_TRIANGLE_HALF,
      top: up ? cy : cy - 2 * EDGE_TRIANGLE_HALF,
      bottom: up ? cy + 2 * EDGE_TRIANGLE_HALF : cy,
    }
  })
  const obstacles = dotRects.concat(triangleRects)
  const placedRects: LabelRect[] = []
  const rowStep = POINT_LABEL_FONT_SIZE + POINT_LABEL_DESCENT + 2

  return geometry.points.flatMap(({ point, index, cx, cy, radius }) => {
    const full = point.label
    if (full.length === 0) {
      return []
    }
    const r = radius + 2
    const text = full.length > POINT_LABEL_MAX_CHARS ? `${full.slice(0, POINT_LABEL_MAX_CHARS - 1)}…` : full
    const halfWidth = (text.length * POINT_LABEL_CHAR_WIDTH) / 2
    const x = Math.min(Math.max(cx, plot.x + halfWidth), plot.x + plot.width - halfWidth)

    for (const slot of POINT_LABEL_SLOTS) {
      const baseline = slot.above
        ? cy - r - POINT_LABEL_GAP - POINT_LABEL_DESCENT - slot.row * rowStep
        : cy + r + POINT_LABEL_GAP + POINT_LABEL_FONT_SIZE + slot.row * rowStep
      const rect: LabelRect = {
        left: x - halfWidth - POINT_LABEL_GAP / 2,
        right: x + halfWidth + POINT_LABEL_GAP / 2,
        top: baseline - POINT_LABEL_FONT_SIZE,
        bottom: baseline + POINT_LABEL_DESCENT,
      }
      if (rect.top < plot.y || rect.bottom > plot.y + plot.height) {
        continue
      }
      if (obstacles.some((obstacle) => rectsIntersect(rect, obstacle))) {
        continue
      }
      if (placedRects.some((other) => rectsIntersect(rect, other))) {
        continue
      }
      placedRects.push(rect)
      return [{ key: `${pointKey(point)}-${index}`, x, y: baseline, text }]
    }
    return []
  })
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

// Call: `ScatterTooltipContent(h, { point, xLabel, yLabel, xFormatter, yFormatter, tooltipExtra? })`; the box the tooltip shows for a point.
export const ScatterTooltipContent = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly point: ScatterDataPoint
    readonly xLabel: string
    readonly yLabel: string
    readonly xFormatter: (value: number) => string
    readonly yFormatter: (value: number) => string
    readonly tooltipExtra?: ScatterTooltipExtra | undefined
  },
) =>
  h.div
    .class(
      'grid min-w-[8rem] items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl',
    )
    .children(
      h.div.class('font-medium').children(input.point.label),
      h.div
        .class('grid gap-1.5')
        .children(
          h.div
            .class('flex w-full items-center justify-between gap-4')
            .children(
              h.span.class('text-muted-foreground').children(input.xLabel),
              h.span
                .class('font-mono font-medium tabular-nums text-foreground')
                .children(input.xFormatter(input.point.x)),
            ),
          h.div
            .class('flex w-full items-center justify-between gap-4')
            .children(
              h.span.class('text-muted-foreground').children(input.yLabel),
              // Edge markers plot pinned at the domain edge; report their real y.
              h.span
                .class('font-mono font-medium tabular-nums text-foreground')
                .children(input.yFormatter(typeof input.point.trueY === 'number' ? input.point.trueY : input.point.y)),
            ),
        ),
      input.tooltipExtra ? h.div.class('grid gap-1.5').children(input.tooltipExtra(h, input.point)) : null,
    )

type H = Html.H<typeof ScatterChartMessage.Type>

const layer = (h: H, zIndex: number, children: View.Input<typeof ScatterChartMessage.Type> = null) =>
  h.g.attr('tabindex', '-1').class(`recharts-zIndex-layer_${zIndex}`).key(String(zIndex)).children(children)

const lineOf = (h: H, segment: ReferenceSegment) =>
  h.line.attrs({ x1: String(segment.x1), y1: String(segment.y1), x2: String(segment.x2), y2: String(segment.y2) })

const tickText = (h: H, label: TickLabel, anchor: 'middle' | 'end') => {
  const text = h.svgText
    .attrs({
      stroke: 'none',
      x: String(label.x),
      y: String(label.y),
      'text-anchor': anchor,
      fill: TICK_FILL,
    })
    .class('recharts-text recharts-cartesian-axis-tick-value')
  return text.children(
    label.lines.map((line, index) =>
      h.tspan.attrs({ x: String(label.x), dy: line.dy }).key(`${line.text}-${index}`).children(line.text),
    ),
  )
}

const axisLabelText = (h: H, spec: AxisLabelSpec, value: string, style: Html.Style, key: string) => {
  const text = h.svgText
    .attrs({
      'font-size': '12',
      x: String(spec.x),
      y: String(spec.y),
      'text-anchor': spec.textAnchor,
      fill: LABEL_FILL,
    })
    .class('recharts-text recharts-label')
    .style(style)
    .key(key)
  const rotated = spec.angle === 0 ? text : text.attr('transform', `rotate(${spec.angle}, ${spec.x}, ${spec.y})`)
  return rotated.children(h.tspan.attrs({ x: String(spec.x), dy: spec.dy }).children(value))
}

const symbolOf = (
  h: H,
  input: {
    readonly itemId: string
    readonly series: 'points' | 'markers'
    readonly plotted: PlottedPoint
    readonly fill: string
    readonly fillOpacity: number | undefined
    readonly clickable: boolean
    readonly custom: boolean
  },
) => {
  const { cx, cy, radius } = input.plotted
  const shape = input.custom
    ? triangleOf(h, input.plotted, input.fill)
    : h.path
        .attrs({
          fill: input.fill,
          stroke: 'var(--color-card)',
          'stroke-width': '2',
          'data-recharts-item-id': input.itemId,
          transform: `translate(${cx}, ${cy})`,
          d: `M${radius},0A${radius},${radius},0,1,1,${-radius},0A${radius},${radius},0,1,1,${radius},0`,
          'fill-opacity': input.fillOpacity === undefined ? undefined : String(input.fillOpacity),
        })
        .class('recharts-symbols', input.clickable && 'cursor-pointer')
  return h.g
    .class('recharts-layer recharts-scatter-symbol')
    .key(`${input.series}-${input.plotted.index}`)
    .on('mouseenter', () => ScatterChartMessage.EnteredPoint({ series: input.series, index: input.plotted.index }))
    .on('mouseleave', () => ScatterChartMessage.LeftPoint())
    .on('click', () => ScatterChartMessage.ClickedPoint({ series: input.series, index: input.plotted.index }))
    .children(h.g.class('recharts-layer recharts-shape').children(shape))
}

// The custom shape of the edge markers: a triangle pointing past the edge it crossed.
const triangleOf = (h: H, plotted: PlottedPoint, fill: string) => {
  const { cx, cy } = plotted
  const up = (plotted.point as PinnedMarker).clampedTo !== 'bottom'
  const half = EDGE_TRIANGLE_HALF
  const d = up
    ? `M ${cx} ${cy} L ${cx + half} ${cy + 2 * half} L ${cx - half} ${cy + 2 * half} Z`
    : `M ${cx} ${cy} L ${cx + half} ${cy - 2 * half} L ${cx - half} ${cy - 2 * half} Z`
  return h.path.attrs({ d, fill, stroke: 'var(--color-card)', 'stroke-width': '1' })
}

const scatterOf = (
  h: H,
  input: {
    readonly itemId: string
    readonly series: 'points' | 'markers'
    readonly points: PlottedPoint[]
    readonly props: ScatterChartProps
    readonly custom: boolean
  },
) => {
  const { props } = input
  const seriesKey = props.seriesKey ?? 'points'
  const renderCells = props.highlightedId != null || props.pointFill !== undefined
  const clickable = props.clickable === true
  return h.g
    .attr('id', input.itemId)
    .class('recharts-layer recharts-scatter', clickable && 'cursor-pointer')
    .key(input.series)
    .children(
      h.g
        .class('recharts-layer')
        .children(
          h.g.class('recharts-layer').children(
            input.points.map((plotted) => {
              const fill = renderCells
                ? (props.pointFill?.(plotted.point) ?? `var(--color-${seriesKey})`)
                : `var(--color-${seriesKey})`
              const opacity =
                props.highlightedId == null || pointKey(plotted.point) === props.highlightedId ? 1 : 0.25
              return symbolOf(h, {
                itemId: input.itemId,
                series: input.series,
                plotted,
                fill,
                // A custom shape draws its own paint: the cell's opacity never reaches it.
                fillOpacity: renderCells && !input.custom ? opacity : undefined,
                clickable,
                custom: input.custom,
              })
            }),
          ),
        ),
    )
}

const gridOf = (h: H, geometry: ChartGeometry) => {
  const { plot } = geometry
  const lineAttrs = { 'stroke-dasharray': '3 3', stroke: GRID_STROKE, fill: 'none' }
  return h.g
    .class('recharts-cartesian-grid')
    .children(
      h.g
        .class('recharts-cartesian-grid-horizontal')
        .children(
          geometry.horizontalGrid.map((y, index) =>
            h.line
              .attrs({
                ...lineAttrs,
                x1: String(plot.x),
                y1: String(y),
                x2: String(plot.x + plot.width),
                y2: String(y),
              })
              .key(`line-${index}`),
          ),
        ),
      h.g
        .class('recharts-cartesian-grid-vertical')
        .children(
          geometry.verticalGrid.map((x, index) =>
            h.line
              .attrs({
                ...lineAttrs,
                x1: String(x),
                y1: String(plot.y),
                x2: String(x),
                y2: String(plot.y + plot.height),
              })
              .key(`line-${index}`),
          ),
        ),
    )
}

const axisOf = (h: H, kind: 'xAxis' | 'yAxis', ticks: ChartGeometry['visibleXTicks']) =>
  h.g
    .class(`recharts-layer recharts-cartesian-axis recharts-${kind} ${kind}`)
    .children(
      h.g
        .class(`recharts-cartesian-axis-ticks recharts-${kind}-ticks`)
        .children(
          ticks.length > 0
            ? h.g
                .class(`recharts-cartesian-axis-tick-lines recharts-${kind}-tick-lines`)
                .children(
                  ticks.map((tick) =>
                    h.g
                      .class('recharts-layer recharts-cartesian-axis-tick')
                      .key(`tick-${tick.value}-${tick.coordinate}-${tick.tickCoord}`),
                  ),
                )
            : null,
        ),
    )

const referenceLineOf = (h: H, segment: ReferenceSegment, attrs: { readonly [name: string]: string }, key: string) =>
  h.g
    .class('recharts-layer recharts-reference-line')
    .key(key)
    .children(
      lineOf(h, segment)
        .attrs({ fill: 'none', 'fill-opacity': '1', 'stroke-width': '1' })
        .attrs(attrs)
        .class('recharts-reference-line-line'),
    )

const chartSvg = (h: H, props: ScatterChartProps, model: typeof ScatterChartModel.Type, geometry: ChartGeometry) => {
  const { plot } = geometry
  const seriesKey = props.seriesKey ?? 'points'
  const showAxisTitles = props.showAxisTitles ?? false
  const clipId = `${props.id}-clip`
  const pointsId = `${props.id}-scatter-0`
  const markersId = `${props.id}-scatter-1`
  const activePoint =
    model.active === null
      ? undefined
      : (model.active.series === 'points' ? geometry.points : geometry.markers).find(
          (plotted) => plotted.index === model.active?.index,
        )
  const renderPointLabels = props.showPointLabels === true && props.data.length <= MAX_POINT_LABELS
  const pointLabels = renderPointLabels ? computePointLabels(props, geometry) : []

  const zeroLineProps = {
    stroke: 'var(--color-muted-foreground)',
    'stroke-dasharray': '3 3',
    'stroke-opacity': '0.6',
  }
  const referenceLines = [
    geometry.zeroLine === null ? null : referenceLineOf(h, geometry.zeroLine, zeroLineProps, 'zero'),
    geometry.trendLine === null
      ? null
      : referenceLineOf(
          h,
          geometry.trendLine,
          {
            'clip-path': `url(#${clipId})`,
            stroke: `var(--color-${seriesKey})`,
            'stroke-width': '2',
            'stroke-dasharray': '4 4',
          },
          'trend',
        ),
    geometry.trendAnchor === null || props.trendLine?.label === undefined
      ? null
      : referenceLineOf(h, geometry.trendAnchor, { stroke: 'none' }, 'trend-label'),
  ]

  const cursor =
    activePoint === undefined || model.dismissed
      ? null
      : h.path
          .attrs({
            stroke: GRID_STROKE,
            'pointer-events': 'none',
            'stroke-dasharray': '3 3',
            d: `M${activePoint.cx},${plot.y}v${plot.height}M${plot.x},${activePoint.cy}h${plot.width}`,
          })
          .class('recharts-cross recharts-tooltip-cursor')

  const labelStyleMuted = { fill: 'var(--color-muted-foreground)' }
  const labels = [
    geometry.xTickLabels.length > 0
      ? h.g
          .class('recharts-cartesian-axis-tick-labels recharts-xAxis-tick-labels')
          .key('x-ticks')
          .children(
            geometry.xTickLabels.map((label) =>
              h.g
                .class('recharts-layer recharts-cartesian-axis-tick-label')
                .key(label.key)
                .children(tickText(h, label, 'middle')),
            ),
          )
      : null,
    showAxisTitles ? axisLabelText(h, geometry.xLabel, props.xLabel ?? 'x', labelStyleMuted, 'x-label') : null,
    geometry.yTickLabels.length > 0
      ? h.g
          .class('recharts-cartesian-axis-tick-labels recharts-yAxis-tick-labels')
          .key('y-ticks')
          .children(
            geometry.yTickLabels.map((label) =>
              h.g
                .class('recharts-layer recharts-cartesian-axis-tick-label')
                .key(label.key)
                .children(tickText(h, label, 'end')),
            ),
          )
      : null,
    showAxisTitles
      ? axisLabelText(
          h,
          geometry.yLabel,
          props.yLabel ?? 'y',
          { textAnchor: 'middle', fill: 'var(--color-muted-foreground)' },
          'y-label',
        )
      : null,
    geometry.trendLabel === null || props.trendLine?.label === undefined
      ? null
      : axisLabelText(h, geometry.trendLabel, props.trendLine.label, { fill: 'var(--color-foreground)' }, 'trend-text'),
    pointLabels.length > 0
      ? h.g
          .attr('pointer-events', 'none')
          .key('point-labels')
          .children(
            pointLabels.map((label) =>
              h.svgText
                .attrs({
                  x: String(label.x),
                  y: String(label.y),
                  'text-anchor': 'middle',
                  'font-size': String(POINT_LABEL_FONT_SIZE),
                })
                .style({ fill: 'var(--color-foreground)' })
                .key(label.key)
                .children(label.text),
            ),
          )
      : null,
  ]

  const content = (zIndex: number): View.Input<typeof ScatterChartMessage.Type> => {
    switch (zIndex) {
      case -100:
        return props.showGrid === false ? null : gridOf(h, geometry)
      case 400:
        return referenceLines
      case 500:
        return [axisOf(h, 'xAxis', geometry.visibleXTicks), axisOf(h, 'yAxis', geometry.visibleYTicks)]
      case 600:
        return [
          scatterOf(h, { itemId: pointsId, series: 'points', points: geometry.points, props, custom: false }),
          geometry.pinned === null
            ? null
            : scatterOf(h, { itemId: markersId, series: 'markers', points: geometry.markers, props, custom: true }),
        ]
      case 1100:
        return cursor
      case 2000:
        return labels
      default:
        return null
    }
  }

  return h.svg
    .attrs({
      role: 'application',
      tabindex: '0',
      class: 'recharts-surface',
      width: String(geometry.width),
      height: String(geometry.height),
      viewBox: `0 0 ${geometry.width} ${geometry.height}`,
    })
    .style({ width: '100%', height: '100%', display: 'block' })
    .children(
      Z_LAYERS.flatMap((zIndex) =>
        zIndex === 100
          ? [
              h.defs
                .key('defs')
                .children(
                  h.clipPath
                    .id(clipId)
                    .children(
                      h.rect.attrs({
                        x: String(plot.x),
                        y: String(plot.y),
                        height: String(plot.height),
                        width: String(plot.width),
                      }),
                    ),
                ),
              layer(h, zIndex, content(zIndex)),
            ]
          : [layer(h, zIndex, content(zIndex))],
      ),
    )
}

const tooltipOf = (h: H, props: ScatterChartProps, model: typeof ScatterChartModel.Type, geometry: ChartGeometry) => {
  const activePoint =
    model.active === null
      ? undefined
      : (model.active.series === 'points' ? geometry.points : geometry.markers).find(
          (plotted) => plotted.index === model.active?.index,
        )
  const active = activePoint !== undefined
  const translate = getTooltipTranslate({
    allowEscapeViewBox: { x: false, y: false },
    coordinate: activePoint === undefined ? undefined : { x: activePoint.cx, y: activePoint.cy },
    offsetTop: TOOLTIP_OFFSET,
    offsetLeft: TOOLTIP_OFFSET,
    position: undefined,
    reverseDirection: { x: false, y: false },
    tooltipBox: { width: model.tooltipWidth, height: model.tooltipHeight },
    useTranslate3d: false,
    viewBox: geometry.plot,
  })
  const visible = !model.dismissed && active
  return h.div
    .attr('tabindex', '-1')
    .class(translate.cssClasses)
    .style({
      transition: active ? TOOLTIP_TRANSITION : undefined,
      transform: translate.cssProperties.transform,
      pointerEvents: 'none',
      position: 'absolute',
      top: '0px',
      left: '0px',
      visibility: visible ? 'visible' : 'hidden',
    })
    .onMount(
      ObserveTooltipBox({ signature: `${model.active?.series ?? ''}:${model.active?.index ?? ''}` }).pipe(
        Mount.map((size) => ScatterChartMessage.ResizedTooltip(size)),
      ),
    )
    .children(
      activePoint === undefined
        ? null
        : ScatterTooltipContent(h, {
            point: activePoint.point,
            xLabel: props.xLabel ?? 'x',
            yLabel: props.yLabel ?? 'y',
            xFormatter: props.xFormatter ?? ((value: number) => value.toLocaleString()),
            yFormatter: props.yFormatter ?? ((value: number) => value.toLocaleString()),
            tooltipExtra: props.tooltipExtra,
          }),
    )
}

const sameSize = (a: number, b: number) => Math.abs(a - b) <= 1

// Call: `ScatterChart(h, { key?, props: { id, data, config, ...same fields as the React ScatterChart }, onEmit: { Picked: ({ point }) => ... } })`.
// `tooltipExtra` takes `(h, point)` and returns markup; `clickable` is true when the parent handles `Picked`.
export const ScatterChart = Html.component({
  name: 'ScatterChart',
  props: ScatterChartProps,
  model: ScatterChartModel,
  message: ScatterChartMessage,
  events: ScatterChartEvents,
}).make({
  init: () => ({ width: 0, height: 0, active: null, tooltipWidth: 0, tooltipHeight: 0, dismissed: false }),
  update: {
    ResizedContainer: ($, { width, height }) =>
      $.model.width === width && $.model.height === height ? $.model : $.evolve({ width, height }),
    EnteredPoint: ($, { series, index }) => $.evolve({ active: { series, index }, dismissed: false }),
    LeftPoint: ($) => $.evolve({ active: null, dismissed: false }),
    ClickedPoint: ($, { series, index }) => {
      const pinned = pinEdgeMarkers($.props.yDomain, $.props.edgeMarkers)
      const point = series === 'points' ? $.props.data[index] : pinned?.[index]
      return point === undefined ? $.model : $.emit(ScatterChartEvents.Picked({ point }))
    },
    // Recharts keeps the last box it measured, so an empty box (no content) is not a size.
    ResizedTooltip: ($, { width, height }) =>
      width <= 0 ||
      height <= 0 ||
      (sameSize($.model.tooltipWidth, width) && sameSize($.model.tooltipHeight, height))
        ? $.model
        : $.evolve({ tooltipWidth: width, tooltipHeight: height }),
    PressedEscape: ($) => ($.model.dismissed ? $.model : $.evolve({ dismissed: true })),
  },
  subscriptions: ({ model }) => [
    model.active !== null &&
      HtmlSubscription.onDocument('keydown', ({ key }) =>
        key === 'Escape' ? ScatterChartMessage.PressedEscape() : undefined,
      ),
  ],
  view: (h, model) => {
    const props = h.props
    const sized = model.width > 0 && model.height > 0
    const geometry = sized ? buildGeometry(props, model.width, model.height) : null
    const wrapper = h.div
      .class('recharts-wrapper')
      .style({
        position: 'relative',
        cursor: 'default',
        width: sized ? `${model.width}px` : '0px',
        height: sized ? `${model.height}px` : '0px',
      })
      .onMount(ObserveChartSize().pipe(Mount.map((size) => ScatterChartMessage.ResizedContainer(size))))
      .children(
        geometry === null ? null : tooltipOf(h, props, model, geometry),
        geometry === null ? null : chartSvg(h, props, model, geometry),
      )
    const chart = ChartContainer(h, {
      id: props.id,
      config: props.config,
      class: cn(props.className, 'min-h-[100px]'),
      children: [wrapper],
    })
    return props.style === undefined ? chart : chart.style(props.style)
  },
})
