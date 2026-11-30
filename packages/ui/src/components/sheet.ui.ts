import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dialog as KitDialog, DialogModal } from '@effect/ui-kit/Dialog'
import { Schema } from 'effect'
import { X } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

const SheetMessage = UiSchema.TaggedEnum({
  RequestedOpenSheet: {},
  RequestedCloseSheet: {},
})

export const SheetProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  modal: Schema.optional(DialogModal),
})

export const SheetEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
})

// Radix's Dialog (which Sheet wraps) keeps its own open state when uncontrolled; the kit's is controlled. This owner holds it; a defined `open` prop wins and the owner only emits the request.
// Call: `Sheet(h, { props: { open }, onEmit: { RequestedOpen: () => msg, RequestedClose: () => msg }, view: (sheet) => h.div(SheetTrigger(sheet, ...), SheetContent(h, sheet, {...})) })`.
export const Sheet = Html.component({
  name: 'UiSheet',
  props: SheetProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: SheetMessage,
  events: SheetEvents,
}).make({
  init: ({ props }) => ({ open: props.defaultOpen ?? false }),
  update: {
    RequestedOpenSheet: ($) =>
      $.props.open === undefined
        ? $.evolve({ open: true }).emit(SheetEvents.RequestedOpen())
        : $.emit(SheetEvents.RequestedOpen()),
    RequestedCloseSheet: ($) =>
      $.props.open === undefined
        ? $.evolve({ open: false }).emit(SheetEvents.RequestedClose())
        : $.emit(SheetEvents.RequestedClose()),
  },
  parts: (p, model) =>
    p.child(KitDialog, {
      props: { open: p.props.open ?? model.open, modal: p.props.modal, forceRenderBackdrop: true },
      onEmit: {
        RequestedOpen: () => SheetMessage.RequestedOpenSheet(),
        RequestedClose: () => SheetMessage.RequestedCloseSheet(),
        Settled: () => undefined,
      },
      parts: (sheet) => sheet,
    }),
})

export interface SheetParts {
  readonly open: boolean
  readonly trigger: View.Part<'button', []>
  readonly portal: <B extends View.PartTarget<'dialog'>>(element: B) => ReturnType<B['attr']> | undefined
  readonly backdrop: <B extends View.PartTarget<'div'>>(element: B) => ReturnType<B['attr']> | undefined
  readonly popup: View.Part<'div', []>
  readonly title: View.Part<'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', []>
  readonly description: View.Part<'p', []>
  readonly close: View.Part<'button', []>
}

const stateOf = (sheet: SheetParts) => (sheet.open ? 'open' : 'closed')

// The trigger: `SheetTrigger(sheet, Button(h, {...}))` (Radix `<SheetTrigger asChild>`).
export const SheetTrigger = <B extends View.PartTarget<'button'>>(sheet: SheetParts, element: B): ReturnType<B['attr']> =>
  sheet.trigger(element).attrs({ 'data-slot': 'sheet-trigger', 'data-state': stateOf(sheet) })

// `SheetClose(sheet, Button(h, {...}))` (Radix `<SheetClose asChild>`).
export const SheetClose = <B extends View.PartTarget<'button'>>(sheet: SheetParts, element: B): ReturnType<B['attr']> =>
  sheet.close(element).attrs({ 'data-slot': 'sheet-close' })

export const SheetOverlay = <Msg>(h: Html.H<Msg>, sheet: SheetParts) =>
  sheet.backdrop(
    h.div
      .attrs({ 'data-slot': 'sheet-overlay', 'data-state': stateOf(sheet) })
      .class(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50',
      ),
  )

// The top-layer `<dialog>` with overlay and content, drawn in place; it is `undefined` while the sheet is closed, so it adds no node.
export const SheetContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  sheet: SheetParts,
  input: {
    readonly class?: string | undefined
    readonly side?: 'top' | 'right' | 'bottom' | 'left' | undefined
    // Radix's `{...props}` on the content: attributes and inline style land on the content element and win over its own.
    readonly attrs?: { readonly [name: string]: string | undefined } | undefined
    readonly style?: Html.Style | undefined
    readonly children: C
  },
) => {
  const side = input.side ?? 'right'
  return sheet.portal(h.dialog.attr('role', 'presentation').class('ui-portal overflow-visible border-0 bg-transparent'))?.children(
    SheetOverlay(h, sheet),
    sheet
      .popup(
        h.div.attrs({ role: 'dialog', 'data-slot': 'sheet-content', 'data-state': stateOf(sheet) }).class(
          cn(
            'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-50 flex flex-col gap-4 shadow-lg transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500',
            side === 'right' &&
              'data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm',
            side === 'left' &&
              'data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm',
            side === 'top' &&
              'data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b',
            side === 'bottom' &&
              'data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t',
            input.class,
          ),
        ).attrs(input.attrs ?? {}).style(input.style ?? {}),
      )
      .children(
        input.children,
        SheetClose(
          sheet,
          h.button.class(
            'ring-offset-background focus:ring-ring data-[state=open]:bg-secondary absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none',
          ),
        ).children(Icon(h, 'XIcon', X, { class: 'size-4' }), h.span.class('sr-only').children('Close')),
      ),
  )
}

export const SheetHeader = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div.attrs({ 'data-slot': 'sheet-header' }).class(cn('flex flex-col gap-1.5 p-4', input?.class))

export const SheetFooter = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div.attrs({ 'data-slot': 'sheet-footer' }).class(cn('mt-auto flex flex-col gap-2 p-4', input?.class))

export const SheetTitle = <Msg>(h: Html.H<Msg>, sheet: SheetParts, input?: { readonly class?: string | undefined }) =>
  sheet.title(h.h2.attrs({ 'data-slot': 'sheet-title' }).class(cn('text-foreground font-semibold', input?.class)))

export const SheetDescription = <Msg>(
  h: Html.H<Msg>,
  sheet: SheetParts,
  input?: { readonly class?: string | undefined },
) => sheet.description(h.p.attrs({ 'data-slot': 'sheet-description' }).class(cn('text-muted-foreground text-sm', input?.class)))
