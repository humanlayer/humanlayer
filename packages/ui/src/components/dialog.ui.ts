import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dialog as KitDialog, DialogModal } from '@effect/ui-kit/Dialog'
import { Schema } from 'effect'
import { X } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

const DialogMessage = UiSchema.TaggedEnum({
  RequestedOpenDialog: {},
  RequestedCloseDialog: {},
})

export const DialogProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  modal: Schema.optional(DialogModal),
})

export const DialogEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
})

// Radix's Dialog keeps its own open state when uncontrolled; the kit's is controlled. This owner holds it; a defined `open` prop wins and the owner only emits the request.
// Call: `Dialog(h, { props: { open }, onEmit: { RequestedOpen: () => msg, RequestedClose: () => msg }, view: (dialog) => h.div(DialogTrigger(dialog, ...), DialogContent(h, dialog, {...})) })`.
export const Dialog = Html.component({
  name: 'UiDialog',
  props: DialogProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: DialogMessage,
  events: DialogEvents,
}).make({
  init: ({ props }) => ({ open: props.defaultOpen ?? false }),
  update: {
    RequestedOpenDialog: ($) =>
      $.props.open === undefined
        ? $.evolve({ open: true }).emit(DialogEvents.RequestedOpen())
        : $.emit(DialogEvents.RequestedOpen()),
    RequestedCloseDialog: ($) =>
      $.props.open === undefined
        ? $.evolve({ open: false }).emit(DialogEvents.RequestedClose())
        : $.emit(DialogEvents.RequestedClose()),
  },
  parts: (p, model) =>
    p.child(KitDialog, {
      props: { open: p.props.open ?? model.open, modal: p.props.modal, forceRenderBackdrop: true },
      onEmit: {
        RequestedOpen: () => DialogMessage.RequestedOpenDialog(),
        RequestedClose: () => DialogMessage.RequestedCloseDialog(),
        Settled: () => undefined,
      },
      parts: (dialog) => dialog,
    }),
})

export interface DialogParts {
  readonly open: boolean
  readonly trigger: View.Part<'button', []>
  readonly portal: <B extends View.PartTarget<'dialog'>>(element: B) => ReturnType<B['attr']> | undefined
  readonly backdrop: <B extends View.PartTarget<'div'>>(element: B) => ReturnType<B['attr']> | undefined
  readonly popup: View.Part<'div', []>
  readonly title: View.Part<'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', []>
  readonly description: View.Part<'p', []>
  readonly close: View.Part<'button', []>
}

const stateOf = (dialog: DialogParts) => (dialog.open ? 'open' : 'closed')

// The trigger: `DialogTrigger(dialog, Button(h, {...}))` (Radix `<DialogTrigger asChild>`).
export const DialogTrigger = <B extends View.PartTarget<'button'>>(dialog: DialogParts, element: B) =>
  dialog.trigger(element).attrs({ 'data-slot': 'dialog-trigger', 'data-state': stateOf(dialog) })

// `DialogClose(dialog, Button(h, {...}))` (Radix `<DialogClose asChild>`).
export const DialogClose = <B extends View.PartTarget<'button'>>(dialog: DialogParts, element: B) =>
  dialog.close(element).attrs({ 'data-slot': 'dialog-close' })

export const DialogOverlay = <Msg>(h: Html.H<Msg>, dialog: DialogParts, input?: { readonly class?: string | undefined }) =>
  dialog.backdrop(
    h.div.attrs({ 'data-slot': 'dialog-overlay', 'data-state': stateOf(dialog) }).class(
      cn(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50',
        input?.class,
      ),
    ),
  )

// The top-layer `<dialog>` with overlay and content, drawn in place; it is `undefined` while the dialog is closed, so it adds no node.
export const DialogContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  dialog: DialogParts,
  input: {
    readonly class?: string | undefined
    readonly overlayClass?: string | undefined
    readonly showCloseButton?: boolean | undefined
    readonly children: C
  },
) =>
  dialog.portal(h.dialog.class('ui-portal overflow-visible border-0 bg-transparent'))?.children(
    DialogOverlay(h, dialog, { class: input.overlayClass }),
    dialog
      .popup(
        h.div.attrs({ 'data-slot': 'dialog-content', 'data-state': stateOf(dialog) }).class(
          cn(
            'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg focus-visible:outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
            input.class,
          ),
        ),
      )
      .children(
        input.children,
        (input.showCloseButton ?? true) &&
          DialogClose(
            dialog,
            h.button
              .attrs({ tabindex: '-1' })
              .class(
                "ring-offset-background data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
              ),
          ).children(Icon(h, 'XIcon', X), h.span.class('sr-only').children('Close')),
      ),
  )

export const DialogHeader = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div.attrs({ 'data-slot': 'dialog-header' }).class(cn('flex flex-col gap-2 text-center sm:text-left', input?.class))

export const DialogFooter = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'dialog-footer' })
    .class(cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', input?.class))

export const DialogTitle = <Msg>(h: Html.H<Msg>, dialog: DialogParts, input?: { readonly class?: string | undefined }) =>
  dialog.title(h.h2.attrs({ 'data-slot': 'dialog-title' }).class(cn('text-lg leading-none font-semibold', input?.class)))

export const DialogDescription = <Msg>(
  h: Html.H<Msg>,
  dialog: DialogParts,
  input?: { readonly class?: string | undefined },
) => dialog.description(h.p.attrs({ 'data-slot': 'dialog-description' }).class(cn('text-muted-foreground text-sm', input?.class)))
