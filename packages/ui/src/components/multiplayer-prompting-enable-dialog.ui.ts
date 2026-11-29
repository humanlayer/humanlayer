import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema, Stream } from 'effect'
import { TriangleAlert } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { Button } from './button.ui'
import { Checkbox } from './checkbox.ui'
import { dialogHotkeyStream } from './dialog-hotkeys.ui'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './dialog.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import { Label } from './label.ui'

export const MultiplayerPromptingEnableDialogProps = Schema.Struct({
  open: Schema.Boolean,
  isPending: Schema.optional(Schema.Boolean),
  hotkeyScope: Schema.optional(Schema.String),
})

// Confirmed is `onConfirm()`; RequestedClose is `onOpenChange(false)`, the only value the dialog ever sends.
export const MultiplayerPromptingEnableDialogEvents = UiSchema.TaggedEnum({
  Confirmed: {},
  RequestedClose: {},
})

const MultiplayerPromptingEnableDialogMessage = UiSchema.TaggedEnum({
  ToggledAcknowledged: { checked: Schema.Boolean },
  ClickedCancel: {},
  ClickedConfirm: {},
  PressedConfirmShortcut: {},
  RequestedCloseMultiplayerDialog: {},
})

// `MultiplayerPromptingEnableDialog(h, { props: { open, isPending, hotkeyScope }, onEmit: { Confirmed, RequestedClose } })`.
// cmd+enter confirms while `open`, acknowledged and not pending, in `hotkeyScope` when given.
export const MultiplayerPromptingEnableDialog = Html.component({
  name: 'MultiplayerPromptingEnableDialog',
  props: MultiplayerPromptingEnableDialogProps,
  model: Schema.Struct({ acknowledged: Schema.Boolean }),
  message: MultiplayerPromptingEnableDialogMessage,
  events: MultiplayerPromptingEnableDialogEvents,
}).make({
  init: () => ({ acknowledged: false }),
  update: {
    ToggledAcknowledged: ($, { checked }) => $.evolve({ acknowledged: checked }),
    // handleOpenChange(false): forget the acknowledgement, then tell the parent.
    ClickedCancel: ($) => $.evolve({ acknowledged: false }).emit(MultiplayerPromptingEnableDialogEvents.RequestedClose()),
    RequestedCloseMultiplayerDialog: ($) =>
      $.evolve({ acknowledged: false }).emit(MultiplayerPromptingEnableDialogEvents.RequestedClose()),
    ClickedConfirm: ($) =>
      !$.model.acknowledged || $.props.isPending === true
        ? $.model
        : $.emit(MultiplayerPromptingEnableDialogEvents.Confirmed()),
    PressedConfirmShortcut: ($) =>
      !$.model.acknowledged || $.props.isPending === true
        ? $.model
        : $.emit(MultiplayerPromptingEnableDialogEvents.Confirmed()),
  },
  subscriptions: ({ model, props }) =>
    props.open && model.acknowledged && props.isPending !== true
      ? [
          Subscription.make('confirm', [props.hotkeyScope ?? null], ([scope]) =>
            dialogHotkeyStream({ key: 'enter', mod: true, scope: scope ?? undefined }).pipe(
              Stream.map(() => MultiplayerPromptingEnableDialogMessage.PressedConfirmShortcut()),
            ),
          ),
        ]
      : [],
  view: (h, model) => {
    const isPending = h.props.isPending === true
    return Dialog(h, {
      props: { open: h.props.open },
      onEmit: {
        RequestedOpen: () => undefined,
        // onPointerDownOutside preventDefault: Escape and the close button still close it.
        RequestedClose: ({ reason }) =>
          reason === 'outside-press' ? undefined : MultiplayerPromptingEnableDialogMessage.RequestedCloseMultiplayerDialog(),
      },
      view: (dialog) =>
        DialogContent(h, dialog, {
          class: 'sm:max-w-xl',
          children: [
            DialogHeader(h).children(
              DialogTitle(h, dialog, { class: 'flex items-center gap-2' }).children(
                Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-5 text-amber-500' }),
                'Enable Multiplayer Prompting',
              ),
              DialogDescription(h, dialog).children(
                "Multiplayer Prompting lets trusted collaborators send prompts to coding agents running on session owners' machines.",
              ),
            ),
            h.div
              .class('rounded-lg border border-amber-500/35 bg-amber-500/10 p-4 text-sm')
              .children(
                'Only enable this for an organization whose members you trust. Session owners should actively monitor shared sessions while collaborators have prompt access.',
              ),
            Label(h, { class: 'flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal' }).children(
              Checkbox(h, {
                key: 'acknowledge',
                checked: model.acknowledged,
                onCheckedChange: (checked) => MultiplayerPromptingEnableDialogMessage.ToggledAcknowledged({ checked }),
                ariaLabel: 'Acknowledge Multiplayer Prompting machine access warning',
              }),
              h.span.children("I understand collaborators will be able to run prompts on a session owner's machine."),
            ),
            DialogFooter(h).children(
              Button(h, { variant: 'outline' })
                .on('click', MultiplayerPromptingEnableDialogMessage.ClickedCancel())
                .disabled(isPending)
                .children('Cancel'),
              Button(h)
                .on('click', MultiplayerPromptingEnableDialogMessage.ClickedConfirm())
                .disabled(!model.acknowledged || isPending)
                .children(
                  isPending ? 'Enabling...' : 'Enable Multiplayer Prompting',
                  KeyboardShortcut(h, { size: 'xs' }).children('⌘+ENTER'),
                ),
            ),
          ],
        }) ?? View.text(''),
    })
  },
})
