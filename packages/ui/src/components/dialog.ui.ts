import type { View } from '@effect/ui'
import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dialog as KitDialog, DialogDismissReason, DialogModal } from '@effect/ui-kit/Dialog'
import { Effect, Schema } from 'effect'
import { X } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

const DialogMessage = UiSchema.TaggedEnum({
  RequestedOpenDialog: {},
  RequestedCloseDialog: { reason: DialogDismissReason },
  SettledDialog: { open: Schema.Boolean },
})

// Radix portalled the dialog to <body>, so once it closed with focus on <body> the next Tab started at the top of the document. Drawn in place, the browser keeps the sequential focus starting point inside the hidden dialog and Tab leaves the page: put the starting point back at the top.
const ResetFocusStart = Command.make('ui/ResetFocusStart', {}, () =>
  Effect.sync(() => {
    const active = document.activeElement
    if (active === null || active === document.body) {
      // Focusing a node at the top of <body> and removing it again leaves the starting point at the top, the way an unmounted portal did.
      const probe = document.createElement('div')
      probe.tabIndex = -1
      document.body.prepend(probe)
      probe.focus({ preventScroll: true })
      probe.remove()
    }
    return Component.noop
  }),
)

export const DialogProps = Schema.Struct({
  open: Schema.optional(Schema.Boolean),
  defaultOpen: Schema.optional(Schema.Boolean),
  modal: Schema.optional(DialogModal),
  // `false` leaves focus where it is on close: Radix with no `DialogTrigger` had nothing to return it to.
  finalFocus: Schema.optional(Schema.Boolean),
  // `false` leaves focus where it is on open: Radix's `onOpenAutoFocus` with `preventDefault`.
  initialFocus: Schema.optional(Schema.Boolean),
})

export const DialogEvents = UiSchema.TaggedEnum({
  RequestedOpen: {},
  // The kit's reason (escape-key, outside-press, close-press...) lets a consumer refuse some closes, as Radix's onEscapeKeyDown / onPointerDownOutside did.
  RequestedClose: { reason: DialogDismissReason },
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
    RequestedCloseDialog: ($, { reason }) =>
      $.props.open === undefined
        ? $.evolve({ open: false }).emit(DialogEvents.RequestedClose({ reason }))
        : $.emit(DialogEvents.RequestedClose({ reason })),
    SettledDialog: ($, { open }) => (open ? $.model : $.run(ResetFocusStart.make())),
  },
  parts: (p, model) =>
    p.child(KitDialog, {
      props: { open: p.props.open ?? model.open, modal: p.props.modal, finalFocus: p.props.finalFocus, initialFocus: p.props.initialFocus, forceRenderBackdrop: true },
      onEmit: {
        RequestedOpen: () => DialogMessage.RequestedOpenDialog(),
        RequestedClose: ({ reason }) => DialogMessage.RequestedCloseDialog({ reason }),
        Settled: ({ open }) => DialogMessage.SettledDialog({ open }),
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
export const DialogTrigger = <B extends View.PartTarget<'button'>>(
  dialog: DialogParts,
  element: B,
): ReturnType<B['attr']> =>
  dialog.trigger(element).attrs({ 'data-slot': 'dialog-trigger', 'data-state': stateOf(dialog) })

// `DialogClose(dialog, Button(h, {...}))` (Radix `<DialogClose asChild>`).
export const DialogClose = <B extends View.PartTarget<'button'>>(
  dialog: DialogParts,
  element: B,
): ReturnType<B['attr']> =>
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

// SAFETY: a builder's `style` returns the same builder type; typing the result `B` keeps the popup's requirement `never` (the constraint alone widened it to `any`).
const withStyle = <B extends { readonly style: (style: Html.Style) => unknown }>(
  element: B,
  style: Html.Style | undefined,
): B => (style === undefined ? element : (element.style(style) as B))

// The top-layer `<dialog>` with overlay and content, drawn in place; it is `undefined` while the dialog is closed, so it adds no node.
export const DialogContent = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  dialog: DialogParts,
  input: {
    readonly class?: string | undefined
    readonly overlayClass?: string | undefined
    readonly showCloseButton?: boolean | undefined
    // Radix's `style` prop on `<DialogContent>`.
    readonly style?: Html.Style | undefined
    // Radix's extra props on `<DialogContent>` (`data-testid`...): written first, so `data-slot` and `data-state` stay the part's.
    readonly attrs?: { readonly [name: string]: string | undefined } | undefined
    readonly children: C
  },
) =>
  dialog.portal(h.dialog.attr('role', 'presentation').class('ui-portal overflow-visible border-0 bg-transparent'))?.children(
    DialogOverlay(h, dialog, { class: input.overlayClass }),
    dialog
      .popup(
        withStyle(h.div.attrs({ ...input.attrs, role: 'dialog', 'data-slot': 'dialog-content', 'data-state': stateOf(dialog) }).class(
          cn(
            'bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg focus-visible:outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]',
            input.class,
          ),
        ), input.style),
      )
      // The kit names the portal element; Radix names the `role="dialog"` content. The kit's ids are `<base>-popup`,
      // `<base>-title` and `<base>-description`, so the content points at its own title and description.
      .forward((node) => {
        const base = node.elementAttrs.id?.replace(/-popup$/, '')
        return base === undefined
          ? node
          : node.attrs({ 'aria-labelledby': `${base}-title`, 'aria-describedby': `${base}-description` })
      })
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

// The kit's description part checks the builder's tag (`p`): a `div` is given the `p` tag for the part and gets its own back, as `tooltip.ui.ts` does for a `span`.
const withTag = <B extends object>(builder: B, tag: string): B =>
  Object.assign(Object.create(Object.getPrototypeOf(builder)), builder, { tag })

const divDescription = (part: unknown) => part as View.Part<'div', []>

// Radix `<DialogDescription asChild><div>...</div></DialogDescription>`: the description's id and aria-describedby on a `div`, so it can hold block content.
// SAFETY: the kit's part only writes an id and records it for aria-describedby, which any element takes; its `p` typing is the intended use, not a runtime requirement beyond the tag check.
export const DialogDescriptionDiv = <Msg>(
  h: Html.H<Msg>,
  dialog: DialogParts,
  input?: { readonly class?: string | undefined },
) =>
  withTag(
    divDescription(dialog.description)(
      withTag(h.div.attrs({ 'data-slot': 'dialog-description' }).class(cn('text-muted-foreground text-sm', input?.class)), 'p'),
    ),
    'div',
  )
