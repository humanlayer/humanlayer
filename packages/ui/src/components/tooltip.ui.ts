import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Tooltip as KitTooltip, TooltipAlign, TooltipSide } from '@effect/ui-kit/Tooltip'
import { Schema } from 'effect'

import { cn } from '../lib/utils'

const SHOW_DELAY_MILLISECONDS = 500
// Radix moves the popup away from the trigger by the arrow's height on top of `sideOffset`.
const ARROW_SIZE = 10

const TooltipMessage = UiSchema.TaggedEnum({
  RequestedOpenTooltip: {},
  RequestedCloseTooltip: {},
})

export const TooltipProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  delayDuration: Schema.optional(Schema.Number),
  side: Schema.optional(TooltipSide),
  align: Schema.optional(TooltipAlign),
  sideOffset: Schema.optional(Schema.Number),
  // Radix keeps no padding from the viewport edge; the kit keeps 5px unless told otherwise.
  collisionPadding: Schema.optional(Schema.Number),
})

// Radix's Tooltip keeps its own open state; the kit's is controlled. This owner holds it, so a consumer only draws the parts.
export const Tooltip = Html.component({
  name: 'UiTooltip',
  props: TooltipProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: TooltipMessage,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpenTooltip: ($) => $.evolve({ open: true }),
    RequestedCloseTooltip: ($) => $.evolve({ open: false }),
  },
  parts: (p, model) =>
    p.child(KitTooltip, {
      props: {
        open: p.props.open ?? model.open,
        disabled: p.props.disabled,
        delay: p.props.delayDuration ?? SHOW_DELAY_MILLISECONDS,
        side: p.props.side ?? 'top',
        align: p.props.align ?? 'center',
        sideOffset: (p.props.sideOffset ?? 0) + ARROW_SIZE,
        collisionPadding: p.props.collisionPadding,
        positionMethod: 'fixed',
        // Radix never moves a tooltip to the other axis: a popup too tall for both sides stays on the requested one.
        collisionAvoidance: { fallbackAxisSide: 'none' },
      },
      onEmit: {
        RequestedOpen: () => TooltipMessage.RequestedOpenTooltip(),
        RequestedClose: () => TooltipMessage.RequestedCloseTooltip(),
      },
      parts: (tooltip) => tooltip,
    }),
})

interface TooltipParts {
  readonly open: boolean
  readonly trigger: View.Part<'button' | 'a', []>
  readonly positioner: View.Part<'div', []>
  readonly popup: View.Part<'div', []>
  readonly arrow: View.Part<'div', []>
}

// The trigger: `TooltipTrigger(tooltip, h.button)` (Radix `<TooltipTrigger asChild>` around a button).
export const TooltipTrigger = <B extends View.PartTarget<'button' | 'a'>>(
  tooltip: TooltipParts,
  element: B,
): ReturnType<B['attr']> =>
  tooltip.trigger(element).attrs({
    'data-slot': 'tooltip-trigger',
    'data-state': tooltip.open ? 'delayed-open' : 'closed',
  })

// The kit's trigger part takes only `<button>` and `<a>`; the part checks the builder's tag.
// A `<span>` is retagged for the part and back, so a span trigger (Radix `asChild` around a span) gets the same handlers and attributes.
const retag = <Tag extends string>(builder: object, tag: Tag): View.PartTarget<Tag> =>
  Object.assign(Object.create(Object.getPrototypeOf(builder)), builder, { tag })

// `TooltipSpanTrigger(tooltip, h.span.attrs({ role: 'status', tabindex: '0' })).children(..., TooltipContent(...))`.
// SAFETY: the part only reads and writes attributes and handlers, which any element builder has; the tag is restored on the result.
export const TooltipSpanTrigger = <B extends View.PartTarget<'span'>>(tooltip: TooltipParts, element: B): ReturnType<B['attr']> =>
  retag(tooltip.trigger(retag(element, 'button')), 'span').attr('data-slot', 'tooltip-trigger').attr('data-state', tooltip.open ? 'delayed-open' : 'closed')

// `TooltipTimeTrigger(tooltip, h.time.attr('datetime', iso))`: the same retagging for a `<time>` trigger.
// SAFETY: as TooltipSpanTrigger, the part only reads and writes attributes and handlers; the tag is restored on the result.
export const TooltipTimeTrigger = <B extends View.PartTarget<'time'>>(tooltip: TooltipParts, element: B): ReturnType<B['attr']> =>
  retag(tooltip.trigger(retag(element, 'button')), 'time').attr('data-slot', 'tooltip-trigger').attr('data-state', tooltip.open ? 'delayed-open' : 'closed')

// `TooltipDivTrigger(tooltip, h.div).children(..., TooltipContent(...))`: the same retagging for a `<div>` trigger (Radix `asChild` around a div).
// SAFETY: as TooltipSpanTrigger, the part only reads and writes attributes and handlers; the tag is restored on the result.
export const TooltipDivTrigger = <B extends View.PartTarget<'div'>>(tooltip: TooltipParts, element: B): ReturnType<B['attr']> =>
  retag(tooltip.trigger(retag(element, 'button')), 'div').attr('data-slot', 'tooltip-trigger').attr('data-state', tooltip.open ? 'delayed-open' : 'closed')

// `TooltipLabelTrigger(tooltip, h.label.class('flex')).children(..., TooltipContent(...))`: the same retagging for a `<label>` trigger (Radix `asChild` around a label).
// SAFETY: as TooltipSpanTrigger, the part only reads and writes attributes and handlers; the tag is restored on the result.
export const TooltipLabelTrigger = <B extends View.PartTarget<'label'>>(tooltip: TooltipParts, element: B): ReturnType<B['attr']> =>
  retag(tooltip.trigger(retag(element, 'button')), 'label').attr('data-slot', 'tooltip-trigger').attr('data-state', tooltip.open ? 'delayed-open' : 'closed')

// `TooltipSvgTrigger(tooltip, Icon(h, 'Zap', Zap))`: the same retagging for an `<svg>` trigger (Radix `asChild` around a lucide icon).
// An svg cannot hold the popup: draw `TooltipContent(...)` as its sibling, in the one element that holds both.
// SAFETY: as TooltipSpanTrigger, the part only reads and writes attributes and handlers; the tag is restored on the result.
export const TooltipSvgTrigger = <B extends View.PartTarget<'svg'>>(tooltip: TooltipParts, element: B): ReturnType<B['attr']> =>
  retag(tooltip.trigger(retag(element, 'button')), 'svg').attr('data-slot', 'tooltip-trigger').attr('data-state', tooltip.open ? 'delayed-open' : 'closed')

// The popup with shadcn's classes and arrow. Draw it as the LAST CHILD of the trigger (it is a top-layer popover, out of flow), so the tooltip adds no wrapper element:
// `TooltipTrigger(tooltip, h.button).children('B', TooltipContent(h, tooltip, { children: ['Bold'] }))`.
export const TooltipContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  tooltip: TooltipParts,
  options: {
    readonly class?: string | undefined
    readonly arrowClass?: string | undefined
    readonly children: C
  },
) =>
  tooltip.positioner(h.div.class('ui-portal z-50 min-w-max overflow-visible border-0 bg-transparent')).children(
    tooltip
      .popup(
        h.div.attrs({ 'data-slot': 'tooltip-content', 'data-state': tooltip.open ? 'delayed-open' : 'closed' }).class(
          cn(
            'relative bg-primary text-primary-foreground animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 w-fit origin-(--transform-origin) rounded-md px-3 py-1.5 text-xs text-balance',
            options.class,
          ),
        ),
      )
      .children(
        options.children,
        tooltip.arrow(
          h.div.class(
            cn(
              'bg-primary fill-primary z-50 size-2.5 rotate-45 rounded-[2px]',
              'data-[side=top]:top-full data-[side=top]:translate-y-[calc(-50%_-_2px)]',
              'data-[side=bottom]:bottom-full data-[side=bottom]:translate-y-[calc(50%_+_2px)]',
              'data-[side=left]:left-full data-[side=left]:translate-x-[calc(-50%_-_2px)]',
              'data-[side=right]:right-full data-[side=right]:translate-x-[calc(50%_+_2px)]',
              options.arrowClass,
            ),
          ),
        ),
      ),
  )
