import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'

import { Button } from './button.ui'
import { dialogHotkeyStream } from './dialog-hotkeys.ui'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog.ui'

export const SaveDraftDialogProps = Schema.Struct({
  open: Schema.Boolean,
  // Optional hotkey scope for proper scope-based hotkey handling.
  hotkeyScope: Schema.optional(Schema.String),
})

// RequestedSave is `onSave()`: the consumer closes the dialog (`onOpenChange(false)`) once its save settles. RequestedDiscard is `onDiscard()`, always followed by RequestedClose.
export const SaveDraftDialogEvents = UiSchema.TaggedEnum({
  RequestedSave: {},
  RequestedDiscard: {},
  RequestedClose: {},
})

const SaveDraftDialogMessage = UiSchema.TaggedEnum({
  ClickedSave: {},
  ClickedDiscard: {},
  PressedSaveShortcut: {},
  PressedDiscardKey: {},
  PressedEscape: {},
  RequestedCloseSaveDraftDialog: {},
})

const confirmShortcut = () =>
  typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl'

const KBD_CLASS = 'ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded'

// `SaveDraftDialog(h, { props: { open, hotkeyScope }, onEmit: { RequestedSave, RequestedDiscard, RequestedClose } })`.
// cmd+enter saves, x discards and escape cancels, while `open` with a `hotkeyScope`, in that scope.
export const SaveDraftDialog = Html.component({
  name: 'SaveDraftDialog',
  props: SaveDraftDialogProps,
  model: Schema.Struct({}),
  message: SaveDraftDialogMessage,
  events: SaveDraftDialogEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedSave: ($) => $.emit(SaveDraftDialogEvents.RequestedSave()),
    PressedSaveShortcut: ($) => $.emit(SaveDraftDialogEvents.RequestedSave()),
    ClickedDiscard: ($) => $.emit(SaveDraftDialogEvents.RequestedDiscard(), SaveDraftDialogEvents.RequestedClose()),
    PressedDiscardKey: ($) => $.emit(SaveDraftDialogEvents.RequestedDiscard(), SaveDraftDialogEvents.RequestedClose()),
    PressedEscape: ($) => $.emit(SaveDraftDialogEvents.RequestedClose()),
    RequestedCloseSaveDraftDialog: ($) => $.emit(SaveDraftDialogEvents.RequestedClose()),
  },
  subscriptions: ({ props }) => {
    const scope = props.hotkeyScope
    if (!props.open || scope === undefined || scope === '') {
      return []
    }
    return [
      Subscription.make('save', [scope], ([scope]) =>
        dialogHotkeyStream({ key: 'enter', mod: true, scope }).pipe(
          Stream.map(() => SaveDraftDialogMessage.PressedSaveShortcut()),
        ),
      ),
      Subscription.make('discard', [scope], ([scope]) =>
        dialogHotkeyStream({ key: 'x', scope }).pipe(Stream.map(() => SaveDraftDialogMessage.PressedDiscardKey())),
      ),
      Subscription.make('escape', [scope], ([scope]) =>
        dialogHotkeyStream({ key: 'escape', scope }).pipe(Stream.map(() => SaveDraftDialogMessage.PressedEscape())),
      ),
    ]
  },
  view: (h) =>
    Dialog(h, {
      props: { open: h.props.open },
      onEmit: {
        RequestedOpen: () => undefined,
        // onEscapeKeyDown and onPointerDownOutside preventDefault: only the close button and the footer buttons close it.
        RequestedClose: ({ reason }) =>
          reason === 'escape-key' || reason === 'outside-press'
            ? undefined
            : SaveDraftDialogMessage.RequestedCloseSaveDraftDialog(),
      },
      view: (dialog) =>
        DialogContent(h, dialog, {
          class: 'overflow-hidden',
          children: [
            DialogHeader(h).children(
              DialogTitle(h, dialog, { class: 'flex items-center gap-2 text-base font-bold' }).children(
                'Unsaved Changes',
              ),
              DialogDescription(h, dialog).children(
                'You have unsaved changes in your draft. Would you like to save them before leaving?',
              ),
            ),
            DialogFooter(h, { class: 'flex-col sm:flex-row gap-2' }).children(
              Button(h, { variant: 'outline' })
                .on('click', SaveDraftDialogMessage.ClickedDiscard())
                .children('Discard', h.kbd.class(KBD_CLASS).children('X')),
              Button(h)
                .on('click', SaveDraftDialogMessage.ClickedSave())
                .children('Save Draft', h.kbd.class(KBD_CLASS).children(confirmShortcut(), '+ENTER')),
            ),
          ],
        }) ?? View.text(''),
    }),
})
