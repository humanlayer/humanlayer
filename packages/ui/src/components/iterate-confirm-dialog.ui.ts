import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'
import { IterationCcw } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { Button } from './button.ui'
import { Checkbox } from './checkbox.ui'
import { dialogHotkeyStream } from './dialog-hotkeys.ui'
import {
  Dialog,
  DialogContent,
  DialogDescriptionDiv,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './dialog.ui'
import { Label } from './label.ui'

export const IterateConfirmDialogProps = Schema.Struct({
  open: Schema.Boolean,
  // Unused, as in the React component: the checkbox below is local state.
  silenced: Schema.Boolean,
  hotkeyScope: Schema.optional(Schema.String),
})

// RequestedSilence is `onSilencedChange(true)`, the only value the dialog ever sends; RequestedClose is `onOpenChange(false)`.
export const IterateConfirmDialogEvents = UiSchema.TaggedEnum({
  RequestedSilence: {},
  Confirmed: {},
  RequestedClose: {},
})

const IterateConfirmDialogMessage = UiSchema.TaggedEnum({
  ToggledDontShow: { checked: Schema.Boolean },
  ClickedConfirm: {},
  ClickedCancel: {},
  PressedConfirmShortcut: {},
  PressedEscape: {},
  RequestedCloseIterateDialog: {},
})

const DONT_SHOW_ID = 'dont-show-again'

const dialogStyle = { width: 'min(90%, 35rem)', maxWidth: 'min(90%, 35rem)' }

const confirmShortcut = () =>
  typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Ctrl'

// onSilencedChange(true) comes first, only when the box is checked, then onConfirm, then onOpenChange(false).
const confirmEvents = (dontShow: boolean) => {
  const closing = [IterateConfirmDialogEvents.Confirmed(), IterateConfirmDialogEvents.RequestedClose()]
  return dontShow ? [IterateConfirmDialogEvents.RequestedSilence(), ...closing] : closing
}

// `IterateConfirmDialog(h, { props: { open, silenced, hotkeyScope }, onEmit: { RequestedSilence, Confirmed, RequestedClose } })`.
// The hotkeys listen only while `open` with a `hotkeyScope`, in that scope.
export const IterateConfirmDialog = Html.component({
  name: 'IterateConfirmDialog',
  props: IterateConfirmDialogProps,
  model: Schema.Struct({ localDontShow: Schema.Boolean }),
  message: IterateConfirmDialogMessage,
  events: IterateConfirmDialogEvents,
}).make({
  init: () => ({ localDontShow: false }),
  update: {
    ToggledDontShow: ($, { checked }) =>
      checked
        ? $.evolve({ localDontShow: true }).emit(IterateConfirmDialogEvents.RequestedSilence())
        : $.evolve({ localDontShow: false }),
    ClickedConfirm: ($) => $.evolve({ localDontShow: false }).emit(...confirmEvents($.model.localDontShow)),
    PressedConfirmShortcut: ($) => $.evolve({ localDontShow: false }).emit(...confirmEvents($.model.localDontShow)),
    ClickedCancel: ($) => $.evolve({ localDontShow: false }).emit(IterateConfirmDialogEvents.RequestedClose()),
    PressedEscape: ($) => $.evolve({ localDontShow: false }).emit(IterateConfirmDialogEvents.RequestedClose()),
    RequestedCloseIterateDialog: ($) => $.emit(IterateConfirmDialogEvents.RequestedClose()),
  },
  subscriptions: ({ props }) => {
    const scope = props.hotkeyScope
    if (!props.open || scope === undefined || scope === '') {
      return []
    }
    return [
      Subscription.make('confirm', [scope], ([scope]) =>
        dialogHotkeyStream({ key: 'enter', mod: true, scope }).pipe(
          Stream.map(() => IterateConfirmDialogMessage.PressedConfirmShortcut()),
        ),
      ),
      Subscription.make('escape', [scope], ([scope]) =>
        dialogHotkeyStream({ key: 'escape', scope }).pipe(Stream.map(() => IterateConfirmDialogMessage.PressedEscape())),
      ),
    ]
  },
  view: (h, model) =>
    Dialog(h, {
      props: { open: h.props.open },
      onEmit: {
        RequestedOpen: () => undefined,
        // onEscapeKeyDown and onPointerDownOutside preventDefault: only the close button and the footer buttons close it.
        RequestedClose: ({ reason }) =>
          reason === 'escape-key' || reason === 'outside-press'
            ? undefined
            : IterateConfirmDialogMessage.RequestedCloseIterateDialog(),
      },
      view: (dialog) =>
        DialogContent(h, dialog, {
          class: 'overflow-hidden',
          style: dialogStyle,
          children: [
            DialogHeader(h).children(
              DialogTitle(h, dialog, {
                class: 'flex items-center gap-2 text-[var(--terminal-success)] text-base font-bold',
              }).children(
                Icon(h, 'IterationCcw', IterationCcw, { class: 'h-4 w-4' }),
                'Continue in New Session?',
              ),
              DialogDescriptionDiv(h, dialog, { class: 'space-y-2' }).children(
                h.p.children(
                  'This will launch an iteration on the current workflow phase in a new session. Make sure any feedback is captured in your message or the current artifacts before proceeding.',
                ),
              ),
            ),
            h.div.class('flex items-center space-x-2 py-2').children(
              Checkbox(h, {
                key: DONT_SHOW_ID,
                id: DONT_SHOW_ID,
                checked: model.localDontShow,
                onCheckedChange: (checked) => IterateConfirmDialogMessage.ToggledDontShow({ checked }),
              }),
              Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
                .attr('for', DONT_SHOW_ID)
                .children("Don't show me this again"),
            ),
            DialogFooter(h).children(
              Button(h, { variant: 'outline' })
                .on('click', IterateConfirmDialogMessage.ClickedCancel())
                .children('Cancel'),
              Button(h, { variant: 'loud-success-cta' })
                .on('click', IterateConfirmDialogMessage.ClickedConfirm())
                .children(
                  'Continue in New Session',
                  h.kbd.class('ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded').children(confirmShortcut(), '+ENTER'),
                ),
            ),
          ],
        }) ?? View.text(''),
    }),
})
