import { Mount, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { RotateCcw } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../alert-dialog.ui'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'

export function isMac(): boolean {
  return typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')
}

type FocusTarget = () => HTMLElement | null | undefined

// `portalContainer` is dropped: the dialog is drawn in the top layer, above the review's own `<dialog>`.
// `returnFocus` replaces `returnFocusRef`: it reads the element that receives focus once the dialog has closed.
export const ResetReviewDialogProps = Schema.Struct({
  open: Schema.Boolean,
  returnFocus: Schema.optional(opaque<FocusTarget>()),
})

// `RequestedClose` is `onOpenChange(false)`, the only value the dialog sends; `Confirmed` is `onConfirm`.
export const ResetReviewDialogEvents = UiSchema.TaggedEnum({
  Confirmed: {},
  RequestedClose: {},
})

const ResetReviewDialogMessage = UiSchema.TaggedEnum({
  ClickedReset: {},
  PressedConfirmShortcut: {},
  RequestedCloseResetDialog: {},
})

// Radix's `onCloseAutoFocus`: it ran when the content left the page, so the finalizer of the content's mount does.
const ReturnFocusOnClose = Mount.makeStream(
  'ReturnFocusOnClose',
  { args: { target: opaque<FocusTarget | undefined>() } },
  (_node: HTMLElement, { target }) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            const element = target?.()
            if (element?.isConnected) {
              element.focus()
            }
          }),
        )
      }),
    ),
)

// `ResetReviewDialog(h, { props: { open, returnFocus }, onEmit: { Confirmed, RequestedClose } })`. Cmd or Ctrl+Enter inside the dialog confirms.
// Radix's handler also stopped the key's propagation; the kit cannot, so a document hotkey may still hear it.
export const ResetReviewDialog = Html.component({
  name: 'ResetReviewDialog',
  props: ResetReviewDialogProps,
  model: Schema.Struct({}),
  message: ResetReviewDialogMessage,
  events: ResetReviewDialogEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedReset: ($) => $.emit(ResetReviewDialogEvents.Confirmed(), ResetReviewDialogEvents.RequestedClose()),
    PressedConfirmShortcut: ($) =>
      $.emit(ResetReviewDialogEvents.Confirmed(), ResetReviewDialogEvents.RequestedClose()),
    RequestedCloseResetDialog: ($) => $.emit(ResetReviewDialogEvents.RequestedClose()),
  },
  view: (h) =>
    AlertDialog(h, {
      props: { open: h.props.open },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => ResetReviewDialogMessage.RequestedCloseResetDialog(),
      },
      view: (alertDialog) =>
        AlertDialogContent(h, alertDialog, {
          popup: (element) =>
            element
              .on(
                'keydown',
                ({ key, meta, ctrl }) =>
                  key === 'Enter' && (meta || ctrl) ? ResetReviewDialogMessage.PressedConfirmShortcut() : undefined,
                { preventDefault: true },
              )
              .onMount(ReturnFocusOnClose({ target: h.props.returnFocus })),
          children: [
            AlertDialogHeader(h).children(
              AlertDialogTitle(h, alertDialog, { class: 'flex items-center gap-2 text-base font-bold' }).children(
                Icon(h, 'RotateCcw', RotateCcw, { class: 'size-4' }),
                'Reset review progress?',
              ),
              AlertDialogDescription(h, alertDialog).children(
                'Every file goes back to unreviewed. Until you review a file again, it shows all changes since task start. Comments and the comparison setting stay. This cannot be undone.',
              ),
            ),
            AlertDialogFooter(h).children(
              AlertDialogCancel(h, alertDialog).children(
                'Cancel',
                h.span.attr('aria-hidden', 'true').children(KeyboardShortcut(h, { size: 'xs' }).children('Esc')),
              ),
              Button(h, { variant: 'destructive' })
                .on('click', ResetReviewDialogMessage.ClickedReset())
                .children(
                  'Reset',
                  h.span
                    .attr('aria-hidden', 'true')
                    .children(KeyboardShortcut(h, { size: 'xs' }).children(isMac() ? '⌘+Enter' : 'Ctrl+Enter')),
                ),
            ),
          ],
        }) ?? View.text(''),
    }),
})
