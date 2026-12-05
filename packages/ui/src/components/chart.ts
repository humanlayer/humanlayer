import { Component, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'

import { cn } from '../lib/utils'

// Format: { THEME_NAME: CSS_SELECTOR }
export const THEMES = { light: '', dark: '.dark' } as const

// Helper to extract item config from a payload.
export function getPayloadConfigFromPayload<E>(
  config: Record<string, E>,
  payload: unknown,
  key: string
): E | undefined {
  if (typeof payload !== 'object' || payload === null) {
    return undefined
  }

  const payloadPayload =
    'payload' in payload &&
    typeof payload.payload === 'object' &&
    payload.payload !== null
      ? payload.payload
      : undefined

  let configLabelKey: string = key

  if (
    key in payload &&
    typeof payload[key as keyof typeof payload] === 'string'
  ) {
    configLabelKey = payload[key as keyof typeof payload] as string
  } else if (
    payloadPayload &&
    key in payloadPayload &&
    typeof payloadPayload[key as keyof typeof payloadPayload] === 'string'
  ) {
    configLabelKey = payloadPayload[
      key as keyof typeof payloadPayload
    ] as string
  }

  return configLabelKey in config
    ? config[configLabelKey]
    : config[key]
}

// An icon of a chart config entry: the markup the React version took as a component.
export type ChartIcon = <Msg>(h: Html.H<Msg>) => View.Input<Msg>

export type ChartConfigUi = {
  [k in string]: {
    label?: string
    icon?: ChartIcon
  } & ({ color?: string; theme?: never } | { color?: never; theme: Record<keyof typeof THEMES, string> })
}

// One row of recharts' tooltip / legend payload.
export interface ChartPayloadItem {
  readonly dataKey?: string | number
  readonly name?: string
  readonly value?: number | string | null
  readonly color?: string
  readonly fill?: string
  readonly stroke?: string
  readonly payload?: { readonly fill?: string }
}

// The CSS that defines `--color-<key>` for a chart, per theme.
export const chartStyleCss = (id: string, config: ChartConfigUi): string => {
  const colorConfig = Object.entries(config).filter(([_, itemConfig]) => itemConfig.theme || itemConfig.color)

  if (!colorConfig.length) {
    return ''
  }

  return Object.entries(THEMES)
    .map(
      ([theme, prefix]) => `
${prefix} [data-chart=${id}] {
${colorConfig
  .map(([key, itemConfig]) => {
    const color = itemConfig.theme?.[theme as keyof typeof itemConfig.theme] || itemConfig.color
    return color ? `  --color-${key}: ${color};` : null
  })
  .filter(Boolean)
  .join('\n')}
}
`,
    )
    .join('\n')
}

// Views cannot draw a `<style>`: this mount keeps one as the first child of the chart, as the React version rendered.
export const SyncChartStyle = Mount.makeStream(
  'SyncChartStyle',
  { args: { css: Schema.String } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<Component.Noop>(
      Effect.fnUntraced(function* () {
        const style = yield* Effect.acquireRelease(
          Effect.sync(() => document.createElement('style')),
          (element) => Effect.sync(() => element.remove()),
        )
        yield* Stream.runForEach(changes, ({ css }) =>
          Effect.sync(() => {
            if (css === '') {
              style.remove()
              return
            }
            style.textContent = css
            if (style.parentNode !== node) {
              node.prepend(style)
            }
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

// `children` replaces the ResponsiveContainer's content: recharts is React, so the chart body is the caller's. `id` replaces `useId` and is required.
export const ChartContainer = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly id: string
    readonly config: ChartConfigUi
    readonly class?: string | undefined
    readonly children: C
  },
) => {
  const chartId = `chart-${input.id}`

  return h.div
    .attr('data-chart', chartId)
    .class(
      cn(
        "flex aspect-video justify-center text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50 [&_.recharts-curve.recharts-tooltip-cursor]:stroke-border [&_.recharts-dot[fill='#fff']]:fill-background [&_.recharts-layer]:outline-none [&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border [&_.recharts-radial-bar-background-sector]:fill-muted [&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted [&_.recharts-reference-line_[stroke='#ccc']]:stroke-border [&_.recharts-sector[stroke='#fff']]:stroke-background [&_.recharts-sector]:outline-none [&_.recharts-surface]:outline-none",
        input.class,
      ),
    )
    .onMount(SyncChartStyle({ css: chartStyleCss(chartId, input.config) }))
    .children(
      h.div
        .class('recharts-responsive-container')
        .style({ width: '100%', height: '100%', minWidth: '0px' })
        // The zero-size inner box is what recharts' ResponsiveContainer renders around the chart.
        .children(h.div.style({ width: '0px', height: '0px', overflow: 'visible' }).children(input.children)),
    )
}

interface ChartTooltipContentInput<Msg> {
  readonly config: ChartConfigUi
  readonly active?: boolean | undefined
  readonly payload?: ReadonlyArray<ChartPayloadItem> | undefined
  readonly label?: unknown
  readonly class?: string | undefined
  readonly indicator?: 'line' | 'dot' | 'dashed' | undefined
  readonly hideLabel?: boolean | undefined
  readonly hideIndicator?: boolean | undefined
  readonly labelFormatter?: ((label: unknown, payload: ReadonlyArray<ChartPayloadItem>) => View.Input<Msg>) | undefined
  readonly labelClassName?: string | undefined
  readonly formatter?:
    | ((
        value: number | string | null,
        name: string,
        item: ChartPayloadItem,
        index: number,
        payload: ReadonlyArray<ChartPayloadItem>,
      ) => View.Input<Msg>)
    | undefined
  /** Formats the VALUE only, keeping the row's indicator and label. */
  readonly valueFormatter?: ((value: number) => string) | undefined
  readonly color?: string | undefined
  readonly nameKey?: string | undefined
  readonly labelKey?: string | undefined
}

const tooltipLabel = <Msg>(
  h: Html.H<Msg>,
  input: ChartTooltipContentInput<Msg>,
  payload: ReadonlyArray<ChartPayloadItem>,
) => {
  if (input.hideLabel) {
    return null
  }

  const item = payload[0]
  if (item === undefined) {
    return null
  }
  const key = `${input.labelKey || item.dataKey || item.name || 'value'}`
  const itemConfig = getPayloadConfigFromPayload(input.config, item, key)
  const value =
    !input.labelKey && typeof input.label === 'string'
      ? input.config[input.label]?.label || input.label
      : itemConfig?.label

  if (input.labelFormatter) {
    return h.div.class(cn('font-medium', input.labelClassName)).children(input.labelFormatter(value, payload))
  }

  if (!value) {
    return null
  }

  return h.div.class(cn('font-medium', input.labelClassName)).children(value)
}

const indicatorClasses = (indicator: 'line' | 'dot' | 'dashed', nestLabel: boolean) =>
  cn('shrink-0 rounded-[2px] border-[var(--color-border)] bg-[var(--color-bg)]', {
    'h-2.5 w-2.5': indicator === 'dot',
    'w-1': indicator === 'line',
    'w-0 border-[1.5px] border-dashed bg-transparent': indicator === 'dashed',
    'my-0.5': nestLabel && indicator === 'dashed',
  })

const tooltipRow = <Msg>(
  h: Html.H<Msg>,
  input: ChartTooltipContentInput<Msg>,
  payload: ReadonlyArray<ChartPayloadItem>,
  item: ChartPayloadItem,
  index: number,
  nestLabel: boolean,
) => {
  const indicator = input.indicator ?? 'dot'
  const key = `${input.nameKey || item.name || item.dataKey || 'value'}`
  const itemConfig = getPayloadConfigFromPayload(input.config, item, key)
  // Prioritize CSS variable to match Line stroke colors
  const indicatorColor = item.dataKey
    ? `var(--color-${item.dataKey})`
    : input.color || item.payload?.fill || item.fill || item.stroke || item.color
  const row = h.div
    .key(String(item.dataKey))
    .class(
      cn(
        'flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground',
        indicator === 'dot' && 'items-center',
      ),
    )

  if (input.formatter && item?.value !== undefined && item.name) {
    return row.children(input.formatter(item.value, item.name, item, index, payload))
  }

  const mark = itemConfig?.icon
    ? itemConfig.icon(h)
    : !input.hideIndicator &&
      h.div
        .class(indicatorClasses(indicator, nestLabel))
        .style({ '--color-bg': indicatorColor, '--color-border': indicatorColor })

  return row.children(
    mark,
    h.div
      .class(cn('flex flex-1 justify-between leading-none', nestLabel ? 'items-end' : 'items-center'))
      .children(
        h.div
          .class('grid gap-1.5')
          .children(
            nestLabel ? tooltipLabel(h, input, payload) : null,
            h.span.class('text-muted-foreground').children(itemConfig?.label || item.name),
          ),
        // `!= null`, not truthiness: a series sitting at 0 is a real reading.
        item.value != null &&
          h.span
            .class('font-mono font-medium tabular-nums text-foreground')
            .children(
              input.valueFormatter ? input.valueFormatter(Number(item.value)) : item.value.toLocaleString(),
            ),
      ),
  )
}

// The tooltip body for recharts' `content`; null while inactive or empty.
export const ChartTooltipContent = <Msg>(h: Html.H<Msg>, input: ChartTooltipContentInput<Msg>) => {
  const payload = input.payload
  if (!input.active || !payload?.length) {
    return null
  }

  const nestLabel = payload.length === 1 && (input.indicator ?? 'dot') !== 'dot'

  return h.div
    .class(
      cn(
        'grid min-w-[8rem] items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl',
        input.class,
      ),
    )
    .children(
      !nestLabel ? tooltipLabel(h, input, payload) : null,
      h.div
        .class('grid gap-1.5')
        .children(payload.map((item, index) => tooltipRow(h, input, payload, item, index, nestLabel))),
    )
}

// The legend body for recharts' `content`; null when the payload is empty.
export const ChartLegendContent = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly config: ChartConfigUi
    readonly payload?: ReadonlyArray<ChartPayloadItem> | undefined
    readonly verticalAlign?: 'top' | 'bottom' | 'middle' | undefined
    readonly class?: string | undefined
    readonly hideIcon?: boolean | undefined
    readonly nameKey?: string | undefined
  },
) => {
  const payload = input.payload
  if (!payload?.length) {
    return null
  }

  return h.div
    .class(
      cn(
        // flex-wrap + per-item nowrap: an overflowing legend wraps between items instead of squeezing each label.
        'flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5',
        (input.verticalAlign ?? 'bottom') === 'top' ? 'pb-3' : 'pt-3',
        input.class,
      ),
    )
    .children(
      payload.map((item) => {
        const key = `${input.nameKey || item.dataKey || 'value'}`
        const itemConfig = getPayloadConfigFromPayload(input.config, item, key)

        return h.div
          .key(String(item.value))
          .class('flex items-center gap-1.5 whitespace-nowrap [&>svg]:h-3 [&>svg]:w-3 [&>svg]:text-muted-foreground')
          .children(
            itemConfig?.icon && !input.hideIcon
              ? itemConfig.icon(h)
              : h.div.class('h-2 w-2 shrink-0 rounded-[2px]').style({ backgroundColor: item.color }),
            itemConfig?.label,
          )
      }),
    )
}
