import { UiSchema, View } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { Schema } from 'effect'
import { ShieldOff, TriangleAlert } from 'lucide'

import { Icon } from '../effect-ui/icon'
import {
  bypassDialogConfirmClass,
  bypassDialogKeyAction,
  bypassDialogStyle,
  modifierLabel,
} from './bypass-permissions-dialog.ui'
import { Button } from './button.ui'
import { Checkbox } from './checkbox.ui'
import { Dialog, DialogContent, DialogDescriptionDiv, DialogFooter, DialogHeader, DialogTitle } from './dialog.ui'
import { Label } from './label.ui'

export const BypassPermissionsNudgeDialogProps = Schema.Struct({
  open: Schema.Boolean,
  sessionCount: Schema.optional(Schema.Number),
  // Only whether a scope was given matters: the hook's scope list is not enforced (see the notes on the port).
  hotkeyScope: Schema.optional(Schema.String),
})

// `Confirmed` is `onConfirm(null)`; `RequestedClose` is `onOpenChange(false)`; `Silenced` is `onSilencedChange(true)`.
export const BypassPermissionsNudgeDialogEvents = UiSchema.TaggedEnum({
  Confirmed: {},
  RequestedClose: {},
  Silenced: {},
})

const BypassPermissionsNudgeDialogMessage = UiSchema.TaggedEnum({
  ClickedCancel: {},
  ClickedConfirm: {},
  PressedConfirmShortcut: {},
  PressedEscape: {},
  ToggledDontShow: { checked: Schema.Boolean },
  RequestedCloseBypassPermissionsNudgeDialog: {},
})

// A confirm reports the silencing first when the box is checked, as `handleConfirm` did.
const confirmEvents = (dontShow: boolean) =>
  dontShow
    ? [
        BypassPermissionsNudgeDialogEvents.Silenced(),
        BypassPermissionsNudgeDialogEvents.Confirmed(),
        BypassPermissionsNudgeDialogEvents.RequestedClose(),
      ]
    : [BypassPermissionsNudgeDialogEvents.Confirmed(), BypassPermissionsNudgeDialogEvents.RequestedClose()]

// Draw it as `BypassPermissionsNudgeDialog(h, { props: { open, sessionCount?, hotkeyScope? }, onEmit: { Confirmed, RequestedClose, Silenced } })`.
// The "Don't show me this again" checkbox lives in the Model, as React's local state did, and is cleared on confirm and Escape.
export const BypassPermissionsNudgeDialog = Html.component({
  name: 'BypassPermissionsNudgeDialog',
  props: BypassPermissionsNudgeDialogProps,
  model: Schema.Struct({ dontShow: Schema.Boolean }),
  message: BypassPermissionsNudgeDialogMessage,
  events: BypassPermissionsNudgeDialogEvents,
}).make({
  init: () => ({ dontShow: false }),
  update: {
    ClickedCancel: ($) => $.emit(BypassPermissionsNudgeDialogEvents.RequestedClose()),
    ClickedConfirm: ($) => $.evolve({ dontShow: false }).emit(...confirmEvents($.model.dontShow)),
    PressedConfirmShortcut: ($) => $.evolve({ dontShow: false }).emit(...confirmEvents($.model.dontShow)),
    PressedEscape: ($) => $.evolve({ dontShow: false }).emit(BypassPermissionsNudgeDialogEvents.RequestedClose()),
    ToggledDontShow: ($, { checked }) =>
      checked
        ? $.evolve({ dontShow: true }).emit(BypassPermissionsNudgeDialogEvents.Silenced())
        : $.evolve({ dontShow: false }),
    RequestedCloseBypassPermissionsNudgeDialog: ($) => $.emit(BypassPermissionsNudgeDialogEvents.RequestedClose()),
  },
  subscriptions: ({ props }) => [
    props.open &&
      HtmlSubscription.onDocument(
        'keydown',
        (key) => {
          const action = bypassDialogKeyAction(key, props.hotkeyScope !== undefined && props.hotkeyScope !== '')
          if (action === 'escape') {
            return BypassPermissionsNudgeDialogMessage.PressedEscape()
          }
          return action === 'confirm' ? BypassPermissionsNudgeDialogMessage.PressedConfirmShortcut() : undefined
        },
        { preventDefault: true },
      ),
  ],
  view: (h, model) => {
    const sessionCount = h.props.sessionCount
    const many = sessionCount !== undefined && sessionCount > 1
    return Dialog(h, {
      props: { open: h.props.open },
      onEmit: {
        RequestedOpen: () => undefined,
        // onEscapeKeyDown and onPointerDownOutside preventDefault: only the close button and the footer buttons close it.
        RequestedClose: ({ reason }) =>
          reason === 'escape-key' || reason === 'outside-press'
            ? undefined
            : BypassPermissionsNudgeDialogMessage.RequestedCloseBypassPermissionsNudgeDialog(),
      },
      view: (dialog) =>
        DialogContent(h, dialog, {
          class: 'overflow-hidden',
          style: bypassDialogStyle,
          children: [
            DialogHeader(h).children(
              DialogTitle(h, dialog, {
                class: 'flex items-center gap-2 text-[var(--terminal-error)] text-base font-bold',
              }).children(
                Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4' }),
                'Enable ',
                h.strong.children('Bypass Permissions'),
                many ? ` for ${sessionCount} sessions?` : ' for this session?',
              ),
              DialogDescriptionDiv(h, dialog, { class: 'space-y-2' }).children(
                h.p.children(
                  'Bypassing permissions will ',
                  h.strong.children('automatically accept ALL tool calls'),
                  ` without your approval${many ? ` for all ${sessionCount} selected sessions` : ''}. This includes:`,
                ),
                h.ul
                  .class('list-disc list-inside space-y-1')
                  .children(
                    h.li.children('File edits and writes'),
                    h.li.children('Running bash commands'),
                    h.li.children('Reading files'),
                    h.li.children('Spawning sub-tasks'),
                    h.li.children('All MCP tool calls'),
                  ),
                h.p.class('text-[var(--terminal-error)] font-semibold').children('Use with extreme caution!'),
              ),
            ),
            h.p
              .class('text-muted-foreground text-xs')
              .children(
                'Toggle at anytime with ',
                h.kbd.class('px-1 py-0.5 bg-muted/50 rounded font-mono').children('⌥+Y'),
                ' or the ',
                Icon(h, 'ShieldOff', ShieldOff, { class: 'inline h-3.5 w-3.5 align-text-bottom' }),
                ' button in the bottom left.',
              ),
            h.div.class('flex items-center space-x-2 py-2').children(
              Checkbox(h, {
                key: 'dont-show',
                id: 'bypass-nudge-dont-show',
                checked: model.dontShow,
                onCheckedChange: (checked) => BypassPermissionsNudgeDialogMessage.ToggledDontShow({ checked }),
              }),
              Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
                .attr('for', 'bypass-nudge-dont-show')
                .children("Don't show me this again"),
            ),
            DialogFooter(h).children(
              Button(h, { variant: 'outline' })
                .on('click', BypassPermissionsNudgeDialogMessage.ClickedCancel())
                .children('Cancel'),
              Button(h, { variant: 'outline', class: bypassDialogConfirmClass })
                .on('click', BypassPermissionsNudgeDialogMessage.ClickedConfirm())
                .children(
                  many ? `Bypass Permissions for ${sessionCount} Sessions` : 'Bypass Permissions',
                  h.kbd.class('ml-1 px-1 py-0.5 text-xs bg-muted/50 rounded').children(`${modifierLabel()}+ENTER`),
                ),
            ),
          ],
        }) ?? View.text(''),
    })
  },
})
