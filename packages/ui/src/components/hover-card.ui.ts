import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { PreviewCard as KitPreviewCard, PreviewCardAlign, PreviewCardSide } from '@effect/ui-kit/PreviewCard'
import { Schema } from 'effect'

import { cn } from '../lib/utils'

const OPEN_DELAY_MILLISECONDS = 700
const CLOSE_DELAY_MILLISECONDS = 300

const HoverCardMessage = UiSchema.TaggedEnum({
  RequestedOpenHoverCard: {},
  RequestedCloseHoverCard: {},
})

export const HoverCardProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  openDelay: Schema.optional(Schema.Number),
  closeDelay: Schema.optional(Schema.Number),
  side: Schema.optional(PreviewCardSide),
  align: Schema.optional(PreviewCardAlign),
  sideOffset: Schema.optional(Schema.Number),
  alignOffset: Schema.optional(Schema.Number),
})

export const HoverCardEvents = UiSchema.TaggedEnum({
  ChangedOpen: { open: Schema.Boolean },
})

// Radix's HoverCard keeps its own open state when uncontrolled; the kit's is controlled. This owner holds it, so a consumer only draws the parts.
// A defined `open` prop wins: the owner then only emits `ChangedOpen` (Radix `onOpenChange`) and the caller decides.
export const HoverCard = Html.component({
  name: 'UiHoverCard',
  props: HoverCardProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: HoverCardMessage,
  events: HoverCardEvents,
}).make({
  init: ($) => ({ open: $.props.defaultOpen ?? false }),
  update: {
    RequestedOpenHoverCard: ($) =>
      ($.props.open ?? $.model.open) ? $.model : $.evolve({ open: true }).emit(HoverCardEvents.ChangedOpen({ open: true })),
    RequestedCloseHoverCard: ($) =>
      ($.props.open ?? $.model.open) ? $.evolve({ open: false }).emit(HoverCardEvents.ChangedOpen({ open: false })) : $.model,
  },
  parts: (p, model) =>
    p.child(KitPreviewCard, {
      props: {
        open: p.props.open ?? model.open,
        side: p.props.side ?? 'bottom',
        align: p.props.align ?? 'center',
        sideOffset: p.props.sideOffset ?? 0,
        alignOffset: p.props.alignOffset,
        positionMethod: 'fixed',
      },
      onEmit: {
        RequestedOpen: () => HoverCardMessage.RequestedOpenHoverCard(),
        RequestedClose: () => HoverCardMessage.RequestedCloseHoverCard(),
        Settled: () => undefined,
      },
      parts: (previewCard) => ({
        ...previewCard,
        openDelay: p.props.openDelay ?? OPEN_DELAY_MILLISECONDS,
        closeDelay: p.props.closeDelay ?? CLOSE_DELAY_MILLISECONDS,
      }),
    }),
})

// What the kit's positioner needs of a builder: it keys it by id.
interface KeyedDiv extends View.PartTarget<'div'> {
  readonly key: (key: string) => View.PartTarget<'div'>
}

interface HoverCardParts {
  readonly open: boolean
  readonly openDelay: number
  readonly closeDelay: number
  readonly trigger: <B extends View.PartTarget<'a'>>(options: {
    readonly element: B
    readonly delay?: number | undefined
    readonly closeDelay?: number | undefined
  }) => ReturnType<B['attr']>
  readonly portal: <B extends View.PartTarget<'div'>>(element: B) => ReturnType<B['attr']> | undefined
  readonly positioner: <B extends KeyedDiv>(element: B) => ReturnType<B['attr']>
  readonly popup: View.Part<'div', []>
}

// The trigger: `HoverCardTrigger(hoverCard, h.a.attr('href', url))` (Radix `<HoverCardTrigger asChild>` around a link).
export const HoverCardTrigger = <B extends View.PartTarget<'a'>>(hoverCard: HoverCardParts, element: B) =>
  hoverCard
    .trigger({ element, delay: hoverCard.openDelay, closeDelay: hoverCard.closeDelay })
    .attrs({ 'data-slot': 'hover-card-trigger', 'data-state': hoverCard.open ? 'open' : 'closed' })

// The content with shadcn's classes, drawn immediately BEFORE the trigger in the trigger's parent (it is a top-layer popover, and returns nothing while closed):
// `h.div(HoverCardContent(h, hoverCard, { children: [...] }), HoverCardTrigger(hoverCard, h.a).children('@user'))`.
export const HoverCardContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  hoverCard: HoverCardParts,
  options: {
    readonly class?: string | undefined
    readonly children: C
  },
) =>
  hoverCard
    .portal(h.div)
    ?.children(
      hoverCard
        .positioner(h.div.class('ui-portal z-50 min-w-max overflow-visible border-0 bg-transparent'))
        .children(
          hoverCard
            .popup(
              h.div.attrs({ 'data-slot': 'hover-card-content', 'data-state': hoverCard.open ? 'open' : 'closed' }).class(
                cn(
                  'z-50 w-64 origin-(--transform-origin) rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
                  options.class,
                ),
              ),
            )
            .children(options.children),
        ),
    )
