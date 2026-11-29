import { UiSchema, View } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import { Schema } from 'effect'
import { TriangleAlert } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { Button } from './button.ui'
import { Dialog, DialogContent, DialogDescriptionDiv, DialogFooter, DialogHeader, DialogTitle } from './dialog.ui'

export const BypassPermissionsDialogProps = Schema.Struct({
  open: Schema.Boolean,
  sessionCount: Schema.optional(Schema.Number),
  // Only whether a scope was given matters: the hook's scope list is not enforced (see the notes on the port).
  hotkeyScope: Schema.optional(Schema.String),
})

// `Confirmed` is `onConfirm(null)`; `RequestedClose` is `onOpenChange(false)`.
export const BypassPermissionsDialogEvents = UiSchema.TaggedEnum({
  Confirmed: {},
  RequestedClose: {},
})

const BypassPermissionsDialogMessage = UiSchema.TaggedEnum({
  ClickedCancel: {},
  ClickedConfirm: {},
  PressedConfirmShortcut: {},
  PressedEscape: {},
  RequestedCloseBypassPermissionsDialog: {},
})

const isMac = () => typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')

export const modifierLabel = () => (isMac() ? '⌘' : 'Ctrl')

// `useHotkeys('mod+enter' | 'escape', ...)` when a scope was given (exact modifiers, `mod` is Cmd on a Mac and Ctrl elsewhere);
// otherwise the document listener the component fell back to (Escape, or Cmd/Ctrl+Enter with any other modifiers).
export const bypassDialogKeyAction = (
  key: { readonly key: string; readonly ctrl: boolean; readonly meta: boolean; readonly alt: boolean; readonly shift: boolean },
  scoped: boolean,
): 'escape' | 'confirm' | undefined => {
  const noModifiers = !key.ctrl && !key.meta && !key.alt && !key.shift
  if (key.key === 'Escape') {
    return scoped && !noModifiers ? undefined : 'escape'
  }
  if (key.key !== 'Enter') {
    return undefined
  }
  if (!scoped) {
    return key.meta || key.ctrl ? 'confirm' : undefined
  }
  const mod = isMac() ? key.meta && !key.ctrl : key.ctrl && !key.meta
  return mod && !key.alt && !key.shift ? 'confirm' : undefined
}

export const bypassDialogStyle = { width: 'min(90%, 35rem)', maxWidth: 'min(90%, 35rem)' }

export const bypassDialogConfirmClass =
  'border-[var(--terminal-error)] text-[var(--terminal-error)] hover:bg-[var(--terminal-error)] hover:text-background focus-visible:border-[var(--terminal-error)] focus-visible:ring-[var(--terminal-error)]/50'

const titleSuffix = (sessionCount: number | undefined) => {
  // React rendered a `0` count as the text "0".
  if (sessionCount === 0) {
    return '0'
  }
  return sessionCount !== undefined && sessionCount > 1 ? ` for ${sessionCount} Sessions` : ''
}

// Draw it as `BypassPermissionsDialog(h, { props: { open, sessionCount?, hotkeyScope? }, onEmit: { Confirmed: () => msg, RequestedClose: () => msg } })`.
// Escape and an outside press do not close the Dialog itself; the component's own handlers do.
export const BypassPermissionsDialog = Html.component({
  name: 'BypassPermissionsDialog',
  props: BypassPermissionsDialogProps,
  model: Schema.Struct({}),
  message: BypassPermissionsDialogMessage,
  events: BypassPermissionsDialogEvents,
}).make({
  init: () => ({}),
  update: {
    ClickedCancel: ($) => $.emit(BypassPermissionsDialogEvents.RequestedClose()),
    ClickedConfirm: ($) =>
      $.emit(BypassPermissionsDialogEvents.Confirmed(), BypassPermissionsDialogEvents.RequestedClose()),
    PressedConfirmShortcut: ($) =>
      $.emit(BypassPermissionsDialogEvents.Confirmed(), BypassPermissionsDialogEvents.RequestedClose()),
    PressedEscape: ($) => $.emit(BypassPermissionsDialogEvents.RequestedClose()),
    RequestedCloseBypassPermissionsDialog: ($) => $.emit(BypassPermissionsDialogEvents.RequestedClose()),
  },
  subscriptions: ({ props }) => [
    props.open &&
      HtmlSubscription.onDocument(
        'keydown',
        (key) => {
          const action = bypassDialogKeyAction(key, props.hotkeyScope !== undefined && props.hotkeyScope !== '')
          if (action === 'escape') {
            return BypassPermissionsDialogMessage.PressedEscape()
          }
          return action === 'confirm' ? BypassPermissionsDialogMessage.PressedConfirmShortcut() : undefined
        },
        { preventDefault: true },
      ),
  ],
  view: (h) => {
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
            : BypassPermissionsDialogMessage.RequestedCloseBypassPermissionsDialog(),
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
                `Bypass Permissions${titleSuffix(sessionCount)}`,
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
            DialogFooter(h).children(
              Button(h, { variant: 'outline' })
                .on('click', BypassPermissionsDialogMessage.ClickedCancel())
                .children('Cancel'),
              Button(h, { variant: 'outline', class: bypassDialogConfirmClass })
                .on('click', BypassPermissionsDialogMessage.ClickedConfirm())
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
