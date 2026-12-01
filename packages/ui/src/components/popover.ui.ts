import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
  Popover as KitPopover,
  PopoverAlign,
  PopoverDismissReason,
  PopoverOpenReason,
  PopoverSide,
} from '@effect/ui-kit/Popover'
import { Schema } from 'effect'

import { cn } from '../lib/utils'

const NO_COLLISION_AVOIDANCE = { side: 'none', align: 'none', fallbackAxisSide: 'none' } as const

const PopoverReason = Schema.Union([PopoverOpenReason, PopoverDismissReason])

const PopoverMessage = UiSchema.TaggedEnum({
  RequestedOpenPopover: { reason: PopoverOpenReason },
  RequestedClosePopover: { reason: PopoverDismissReason },
})

export const PopoverProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  modal: Schema.optional(Schema.Boolean),
  side: Schema.optional(PopoverSide),
  align: Schema.optional(PopoverAlign),
  sideOffset: Schema.optional(Schema.Number),
  alignOffset: Schema.optional(Schema.Number),
  // Radix's `onOpenAutoFocus` / `onCloseAutoFocus` with `preventDefault()` are these two.
  initialFocus: Schema.optional(Schema.Boolean),
  finalFocus: Schema.optional(Schema.Boolean),
  // Radix's `avoidCollisions={false}`.
  avoidCollisions: Schema.optional(Schema.Boolean),
  collisionPadding: Schema.optional(Schema.Number),
  // The id of the element the popup is placed against instead of the trigger (a `PopoverAnchor`).
  anchor: Schema.optional(Schema.String),
  // The `id` the trigger carries: the popup is placed against it from the first frame, also when opened without a press (a hotkey).
  triggerId: Schema.optional(Schema.String),
  // Reasons whose close is refused: what Radix's `preventDefault()` in `onEscapeKeyDown`, `onInteractOutside` and `onFocusOutside` did.
  preventClose: Schema.optional(Schema.Array(PopoverDismissReason)),
})

export const PopoverEvents = UiSchema.TaggedEnum({
  ChangedOpen: { open: Schema.Boolean, reason: PopoverReason },
})

// Radix's Popover keeps its own open state when uncontrolled; the kit's is controlled. This owner holds it, so a consumer only draws the parts.
// A defined `open` prop wins: the owner then only emits `ChangedOpen` (Radix `onOpenChange`) and the caller decides.
export const Popover = Html.component({
  name: 'UiPopover',
  props: PopoverProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: PopoverMessage,
  events: PopoverEvents,
}).make({
  init: ($) => ({ open: $.props.defaultOpen ?? false }),
  update: {
    RequestedOpenPopover: ($, { reason }) =>
      ($.props.open ?? $.model.open)
        ? $.model
        : $.evolve({ open: true }).emit(PopoverEvents.ChangedOpen({ open: true, reason })),
    RequestedClosePopover: ($, { reason }) =>
      !($.props.open ?? $.model.open) || $.props.preventClose?.includes(reason) === true
        ? $.model
        : $.evolve({ open: false }).emit(PopoverEvents.ChangedOpen({ open: false, reason })),
  },
  parts: (p, model) =>
    p.child(KitPopover, {
      props: {
        open: p.props.open ?? model.open,
        modal: p.props.modal ?? false,
        side: p.props.side ?? 'bottom',
        align: p.props.align ?? 'center',
        sideOffset: p.props.sideOffset ?? 0,
        alignOffset: p.props.alignOffset,
        initialFocus: p.props.initialFocus,
        finalFocus: p.props.finalFocus,
        collisionAvoidance: p.props.avoidCollisions === false ? NO_COLLISION_AVOIDANCE : undefined,
        collisionPadding: p.props.collisionPadding,
        anchor: p.props.anchor,
        triggerId: p.props.triggerId,
        positionMethod: 'fixed',
      },
      onEmit: {
        RequestedOpen: ({ reason }) => PopoverMessage.RequestedOpenPopover({ reason }),
        RequestedClose: ({ reason }) => PopoverMessage.RequestedClosePopover({ reason }),
        Settled: () => undefined,
      },
      parts: (popover) => popover,
    }),
})

// What the kit's positioner needs of a builder: it keys it by id.
interface KeyedDiv extends View.PartTarget<'div'> {
  readonly key: (key: string) => View.PartTarget<'div'>
}

interface PopoverParts {
  readonly open: boolean
  readonly trigger: <B extends View.PartTarget<'button'>>(options: {
    readonly element: B
    readonly disabled?: boolean | undefined
  }) => ReturnType<B['attr']>
  readonly portal: <B extends View.PartTarget<'dialog'>>(element: B) => ReturnType<B['attr']> | undefined
  readonly positioner: <B extends KeyedDiv>(element: B) => ReturnType<B['attr']>
  readonly popup: View.Part<'div', []>
}

// The trigger: `PopoverTrigger(popover, h.button)` (Radix `<PopoverTrigger asChild>` around a button).
// The kit's trigger owns `disabled`: pass it in `options`, not on the builder.
// The part returns its builder with attributes applied, and `ReturnType<B['attr']>` types that as `R = any`, which makes a component that draws it unmountable: the result is typed as `B`.
// SAFETY: the part returns `element` itself, with attributes and handlers added.
export const PopoverTrigger = <B extends View.PartTarget<'button'>>(
  popover: PopoverParts,
  element: B,
  options?: { readonly disabled?: boolean | undefined },
): B =>
  (popover.trigger({ element, disabled: options?.disabled }) as B)
    .attr('data-slot', 'popover-trigger')
    .attr('data-state', popover.open ? 'open' : 'closed')

// The kit's trigger part takes only a `<button>`; a `<span>` (Radix `asChild` around a Badge) is retagged for the part and back, as `tooltip.ui.ts` does.
// SAFETY: the part only reads and writes attributes and handlers, which any element builder has; the tag is restored on the result.
export const PopoverSpanTrigger = <B extends View.PartTarget<'span'>>(
  popover: PopoverParts,
  element: B,
  options?: { readonly disabled?: boolean | undefined },
): B => {
  const retag = (builder: object, tag: string) =>
    Object.assign(Object.create(Object.getPrototypeOf(builder)), builder, { tag })
  const triggered = popover.trigger({
    element: retag(element, 'button') as View.PartTarget<'button'>,
    disabled: options?.disabled,
  })
  return (retag(triggered, 'span') as B)
    .attr('data-slot', 'popover-trigger')
    .attr('data-state', popover.open ? 'open' : 'closed')
}

// The anchor: `PopoverAnchor(h.div, id)`, with the same `id` as the owner's `anchor` prop.
// Typed as `B`: `ReturnType<B['attr']>` has `R = any`, which makes a component that draws it unmountable.
// SAFETY: `attr` returns `element` itself with the attributes added.
export const PopoverAnchor = <B extends View.PartTarget<'div' | 'input'>>(element: B, id: string): B =>
  element.attr('id', id).attr('data-slot', 'popover-anchor') as B

// The content with shadcn's classes, drawn immediately BEFORE the trigger in the trigger's parent (it is a top-layer popover, and returns nothing while closed):
// `h.div(PopoverContent(h, popover, { children: [...] }), PopoverTrigger(popover, h.button).children('Open'))`.
export const PopoverContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  popover: PopoverParts,
  options: {
    readonly class?: string | undefined
    readonly children: C
  },
) =>
  popover
    .portal(h.dialog.attr('role', 'presentation'))
    ?.children(
      popover
        .positioner(h.div.class('ui-portal z-50 w-auto! min-w-max overflow-visible border-0 bg-transparent'))
        .children(
          popover
            .popup(
              h.div
                .attrs({
                  role: 'dialog',
                  'data-slot': 'popover-content',
                  'data-state': popover.open ? 'open' : 'closed',
                })
                .class(
                cn(
                  'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 z-50 w-72 origin-(--transform-origin) rounded-md border p-4 shadow-md outline-hidden',
                  options.class,
                ),
              ),
            )
            .children(options.children),
        ),
    )
