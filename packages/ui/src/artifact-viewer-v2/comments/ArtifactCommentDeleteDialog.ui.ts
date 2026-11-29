import { Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'
import { Trash2 } from 'lucide'

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/alert-dialog.ui'
import { Button } from '../../components/button.ui'
import { dialogHotkeyStream } from '../../components/dialog-hotkeys.ui'
import { KeyboardShortcut } from '../../components/keyboard-shortcut.ui'
import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { heldStream } from '../../effect-ui/store'

// React's `RefObject<HTMLElement | null>`: read when the dialog closes, never encoded.
interface ReturnFocusRef {
  readonly current: HTMLElement | null
}

export const ArtifactCommentDeleteDialogProps = Schema.Struct({
  open: Schema.Boolean,
  target: Schema.Literals(['reply', 'root']),
  replyCount: Schema.optional(Schema.Number),
  pending: Schema.Boolean,
  error: Schema.optional(Schema.NullOr(Schema.String)),
  returnFocusRef: Schema.optional(opaque<ReturnFocusRef>()),
  hotkeyScope: Schema.optional(Schema.String),
})

export const ArtifactCommentDeleteDialogEvents = UiSchema.TaggedEnum({
  // `onConfirm`: only sent while nothing is pending.
  Confirmed: {},
  // `onOpenChange(false)`: only sent while nothing is pending.
  RequestedClose: {},
})

const ArtifactCommentDeleteDialogMessage = UiSchema.TaggedEnum({
  ClickedCancel: {},
  ClickedConfirm: {},
  PressedConfirmShortcut: {},
  PressedEscape: {},
  RequestedCloseAlertDialog: {},
})

// Radix's `onCloseAutoFocus`: focus goes to the element the caller named, when it is still in the page. The release runs when the dialog's content leaves the page, in a microtask so it comes after the kit's own focus move.
const ReturnFocusOnClose = Mount.makeStream(
  'ReturnFocusOnClose',
  { args: { returnFocusRef: Schema.optional(opaque<ReturnFocusRef>()) } },
  (_node: HTMLElement, { returnFocusRef }) =>
    heldStream({
      hold: () => () => {
        queueMicrotask(() => {
          const target = returnFocusRef?.current
          if (target?.isConnected) {
            target.focus()
          }
        })
      },
    }),
)

const isMac = () => typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')

const rootDescriptionOf = (replyCount: number) =>
  replyCount === 0
    ? 'This deletes the whole comment thread. It has no visible replies.'
    : `This deletes the whole comment thread and its ${replyCount} visible ${replyCount === 1 ? 'reply' : 'replies'}.`

// The confirm dialog for deleting a comment thread or one reply. `hotkeyScope` turns on Cmd/Ctrl+Enter and Escape while nothing is pending.
// Draw it as `ArtifactCommentDeleteDialog(h, { props: {...}, onEmit: { Confirmed: () => msg, RequestedClose: () => msg } })`.
export const ArtifactCommentDeleteDialog = Html.component({
  name: 'ArtifactCommentDeleteDialog',
  props: ArtifactCommentDeleteDialogProps,
  model: Schema.Struct({}),
  message: ArtifactCommentDeleteDialogMessage,
  events: ArtifactCommentDeleteDialogEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedCancel: ($) => ($.props.pending ? $.model : $.emit(ArtifactCommentDeleteDialogEvents.RequestedClose())),
    ClickedConfirm: ($) => ($.props.pending ? $.model : $.emit(ArtifactCommentDeleteDialogEvents.Confirmed())),
    PressedConfirmShortcut: ($) =>
      $.props.pending ? $.model : $.emit(ArtifactCommentDeleteDialogEvents.Confirmed()),
    PressedEscape: ($) => ($.props.pending ? $.model : $.emit(ArtifactCommentDeleteDialogEvents.RequestedClose())),
    RequestedCloseAlertDialog: ($) =>
      $.props.pending ? $.model : $.emit(ArtifactCommentDeleteDialogEvents.RequestedClose()),
  },
  subscriptions: ({ props }) => {
    const scope = props.hotkeyScope
    if (!props.open || props.pending || scope === undefined || scope === '') {
      return []
    }
    return [
      Subscription.make('confirm-hotkey', [scope], ([scope]) =>
        dialogHotkeyStream({ key: 'enter', mod: true, scope }).pipe(
          Stream.map(() => ArtifactCommentDeleteDialogMessage.PressedConfirmShortcut()),
        ),
      ),
      Subscription.make('escape-hotkey', [scope], ([scope]) =>
        dialogHotkeyStream({ key: 'escape', scope }).pipe(
          Stream.map(() => ArtifactCommentDeleteDialogMessage.PressedEscape()),
        ),
      ),
    ]
  },
  view: (h) => {
    const { open, target, pending, error, returnFocusRef } = h.props
    const isRoot = target === 'root'
    return AlertDialog(h, {
      // Radix focused the Cancel part, which is not used here, so focus stayed where it was.
      props: { open, initialFocus: false },
      onEmit: {
        RequestedOpen: () => undefined,
        // onEscapeKeyDown preventDefault: only the buttons and the hotkeys close it.
        RequestedClose: ({ reason }) =>
          reason === 'escape-key' ? undefined : ArtifactCommentDeleteDialogMessage.RequestedCloseAlertDialog(),
      },
      view: (alertDialog) =>
        AlertDialogContent(h, alertDialog, {
          children: [
            AlertDialogHeader(h)
              .onMount(ReturnFocusOnClose({ returnFocusRef }))
              .children(
                AlertDialogTitle(h, alertDialog, {
                  class: 'flex items-center gap-2 text-destructive text-base font-bold',
                }).children(
                  Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4' }),
                  isRoot ? 'Delete comment thread?' : 'Delete reply?',
                ),
                AlertDialogDescription(h, alertDialog).children(
                  isRoot
                    ? rootDescriptionOf(h.props.replyCount ?? 0)
                    : 'This deletes only this reply. The root comment and other replies will stay.',
                ),
              ),
            error
              ? h.p.class('artifact-viewer-v2-comment-delete-error').attr('role', 'alert').children(error)
              : null,
            AlertDialogFooter(h).children(
              Button(h, { variant: 'secondary' })
                .disabled(pending)
                .on('click', ArtifactCommentDeleteDialogMessage.ClickedCancel())
                .children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('ESC')),
              Button(h, { variant: 'destructive' })
                .disabled(pending)
                .on('click', ArtifactCommentDeleteDialogMessage.ClickedConfirm())
                .children(
                  pending ? 'Deleting...' : 'Delete',
                  !pending
                    ? KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(isMac() ? '⌘+ENTER' : 'Ctrl+ENTER')
                    : null,
                ),
            ),
          ],
        }) ?? h.text(''),
    })
  },
})
