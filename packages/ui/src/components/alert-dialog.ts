import type * as Component from '@effect/ui/Component'
import type { View } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dialog as KitDialog, DialogDismissReason } from '@effect/ui-kit/Dialog'
import { Schema } from 'effect'

import { cn } from '../lib/utils'
import { buttonVariants } from './button.react'

const AlertDialogMessage = UiSchema.TaggedEnum({
  RequestedOpenAlertDialog: {},
  RequestedCloseAlertDialog: { reason: DialogDismissReason },
})

export const AlertDialogProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  // `false` leaves focus where it is when the dialog opens, as Radix did when a consumer's Content had no Cancel to focus.
  initialFocus: Schema.optional(Schema.Boolean),
})

export const AlertDialogEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: { reason: DialogDismissReason },
})

// Radix's AlertDialog keeps its own open state when uncontrolled; the kit's is controlled. This owner holds it; a defined `open` prop wins and the owner only emits the request.
// It is a modal dialog that a press outside does not close (`disablePointerDismissal`), as Radix's was. The popup carries role="alertdialog", as Radix's content did.
// Call: `AlertDialog(h, { props: { open }, onEmit: { RequestedOpen: () => msg, RequestedClose: () => msg }, view: (alertDialog) => h.div(AlertDialogContent(h, alertDialog, {...}), AlertDialogTrigger(alertDialog, Button(h, {...}))) })`.
export const AlertDialog = Html.component({
  name: 'UiAlertDialog',
  props: AlertDialogProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: AlertDialogMessage,
  events: AlertDialogEvents,
}).make({
  init: ({ props }) => ({ open: props.defaultOpen ?? false }),
  update: {
    RequestedOpenAlertDialog: ($) =>
      $.props.open === undefined
        ? $.evolve({ open: true }).emit(AlertDialogEvents.RequestedOpen())
        : $.emit(AlertDialogEvents.RequestedOpen()),
    RequestedCloseAlertDialog: ($, { reason }) =>
      $.props.open === undefined
        ? $.evolve({ open: false }).emit(AlertDialogEvents.RequestedClose({ reason }))
        : $.emit(AlertDialogEvents.RequestedClose({ reason })),
  },
  parts: (p, model) =>
    p.child(KitDialog, {
      props: {
        open: p.props.open ?? model.open,
        modal: true,
        disablePointerDismissal: true,
        topLayer: true,
        forceRenderBackdrop: true,
        initialFocus: p.props.initialFocus,
      },
      onEmit: {
        RequestedOpen: () => AlertDialogMessage.RequestedOpenAlertDialog(),
        RequestedClose: ({ reason }) => AlertDialogMessage.RequestedCloseAlertDialog({ reason }),
        Settled: () => undefined,
      },
      parts: (dialog) => dialog,
    }),
})

export type AlertDialogParts = Component.Headless.Parts<typeof KitDialog>

const stateOf = (alertDialog: AlertDialogParts) => (alertDialog.open ? 'open' : 'closed')

// `AlertDialogTrigger(alertDialog, Button(h, {...}))` (Radix `<AlertDialogTrigger asChild>`).
export const AlertDialogTrigger = <B extends View.PartTarget<'button'>>(alertDialog: AlertDialogParts, element: B) =>
  alertDialog.trigger(element).attrs({ 'data-slot': 'alert-dialog-trigger', 'data-state': stateOf(alertDialog) })

export const AlertDialogOverlay = <Msg>(
  h: Html.H<Msg>,
  alertDialog: AlertDialogParts,
  input?: { readonly class?: string | undefined },
) =>
  alertDialog.backdrop(
    h.div.attrs({ 'data-slot': 'alert-dialog-overlay', 'data-state': stateOf(alertDialog) }).class(
      cn(
        'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50',
        input?.class,
      ),
    ),
  )

// The top-layer `<dialog>` with overlay and content, drawn in place; it is `undefined` while closed, so it adds no node. `portalContainer` is dropped: the top layer needs no container.
type DivElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

// `popup` receives the content element before it is drawn: chain what Radix's `onKeyDown` and the like put on it (`popup: (element) => element.on('keydown', ...)`).
export const AlertDialogContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  alertDialog: AlertDialogParts,
  input: {
    readonly class?: string | undefined
    readonly children: C
    readonly popup?: ((element: DivElement<Msg>) => DivElement<Msg>) | undefined
  },
) =>
  alertDialog
    .portal(h.dialog.class('ui-portal overflow-visible border-0 bg-transparent'))
    ?.children(
      AlertDialogOverlay(h, alertDialog),
      alertDialog
        .popup(
          (input.popup ?? ((element: DivElement<Msg>) => element))(
            h.div.attrs({ 'data-slot': 'alert-dialog-content', 'data-state': stateOf(alertDialog), role: 'alertdialog' }).class(
              cn(
                'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg',
                input.class,
              ),
            ),
          ),
        )
        .children(input.children),
    )

export const AlertDialogHeader = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'alert-dialog-header' })
    .class(cn('flex flex-col gap-2 text-center sm:text-left', input?.class))

export const AlertDialogFooter = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'alert-dialog-footer' })
    .class(cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', input?.class))

export const AlertDialogTitle = <Msg>(
  h: Html.H<Msg>,
  alertDialog: AlertDialogParts,
  input?: { readonly class?: string | undefined },
) =>
  alertDialog.title(h.h2.attrs({ 'data-slot': 'alert-dialog-title' }).class(cn('text-lg font-semibold', input?.class)))

export const AlertDialogDescription = <Msg>(
  h: Html.H<Msg>,
  alertDialog: AlertDialogParts,
  input?: { readonly class?: string | undefined },
) =>
  alertDialog.description(
    h.p.attrs({ 'data-slot': 'alert-dialog-description' }).class(cn('text-muted-foreground text-sm', input?.class)),
  )

// Radix's Action closes the dialog, then runs the consumer's `onClick`: chain `.on('click', msg)` and handle the close in `onEmit`.
export const AlertDialogAction = <Msg>(
  h: Html.H<Msg>,
  alertDialog: AlertDialogParts,
  input?: { readonly class?: string | undefined },
) => alertDialog.close(h.button.attr('type', 'button').class(cn(buttonVariants(), input?.class)))

// Radix focuses the Cancel button when the dialog opens; `initialFocus` does the same.
export const AlertDialogCancel = <Msg>(
  h: Html.H<Msg>,
  alertDialog: AlertDialogParts,
  input?: { readonly class?: string | undefined },
) =>
  alertDialog.initialFocus(
    alertDialog.close(h.button.attr('type', 'button').class(cn(buttonVariants({ variant: 'outline' }), input?.class))),
  )
