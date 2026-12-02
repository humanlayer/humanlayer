import type { Html } from '@effect/ui/html'
import type { CodingAgent } from '@humanlayer/schemas/coding-agent'

import type { PermissionsMode, PermissionsModeNoBypass } from '../constants/permission-modes'
import { ArchiveButton } from './action-buttons/archive-button.ui'
import { AutoAdvanceButton } from './action-buttons/auto-advance-button.ui'
import { BypassButton } from './action-buttons/bypass-button.ui'
import { ForkButton } from './action-buttons/fork-button.ui'
import { PermissionModeButton } from './action-buttons/permission-mode-button.ui'

// Session statuses that indicate an "active" session requiring confirmation to archive
export const ACTIVE_SESSION_STATUSES = ['running', 'needs_approval', 'launching', 'resuming'] as const

// The `on*` inputs are the messages each button's event sends. An owner control is drawn only when its message is given, as the React props were: `SessionActionButtons(h, { bypassEnabled, onToggleBypass: msg, permissionsMode, onPermissionModeChange: (mode) => msg, isArchived, sessionStatus, onToggleArchive: msg, ... })`.
export const SessionActionButtons = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly bypassEnabled: boolean
    readonly onToggleBypass: Msg
    readonly permissionsMode: PermissionsMode
    readonly onPermissionModeChange: (mode: PermissionsModeNoBypass) => Msg
    readonly codingAgent?: CodingAgent | undefined
    readonly showAutoAdvance?: boolean | undefined
    readonly autoAdvanceEnabled?: boolean | undefined
    readonly autoAdvanceNextStepName?: string | undefined
    readonly onToggleAutoAdvance?: Msg | undefined
    readonly showFork?: boolean | undefined
    readonly onFork?: Msg | undefined
    readonly forkDisabled?: boolean | undefined
    readonly isArchived: boolean
    readonly sessionStatus: string
    readonly onToggleArchive: Msg
    /** Keycaps for the archive tooltip, one `<kbd>` per entry. Defaults to `['e']`. */
    readonly archiveShortcutKeys?: readonly string[] | undefined
    readonly promptControlsDisabled?: boolean | undefined
    readonly showOwnerControls?: boolean | undefined
  },
) => {
  const promptControlsDisabled = input.promptControlsDisabled ?? false
  const showOwnerControls = input.showOwnerControls ?? true
  const { onToggleAutoAdvance, onFork } = input
  const isActiveSession = ACTIVE_SESSION_STATUSES.includes(
    input.sessionStatus as (typeof ACTIVE_SESSION_STATUSES)[number],
  )

  return h.div.class('flex items-center gap-1').children(
    BypassButton(h, {
      props: { enabled: input.bypassEnabled, disabled: promptControlsDisabled },
      onEmit: { Toggled: () => input.onToggleBypass },
    }),
    PermissionModeButton(h, {
      props: {
        value: input.permissionsMode,
        disabled: promptControlsDisabled || (input.codingAgent !== undefined && input.codingAgent !== 'claude'),
        disabledTooltip: 'Auto-Accept only available for claude code sessions',
        showShortcut: true,
      },
      onEmit: { Picked: ({ mode }) => input.onPermissionModeChange(mode) },
    }),
    showOwnerControls && input.showAutoAdvance === true && onToggleAutoAdvance !== undefined
      ? AutoAdvanceButton(h, {
          props: {
            enabled: input.autoAdvanceEnabled ?? false,
            nextStepName: input.autoAdvanceNextStepName ?? 'next step',
          },
          onEmit: { Toggled: () => onToggleAutoAdvance },
        })
      : null,
    showOwnerControls
      ? ArchiveButton(h, {
          props: { isArchived: input.isArchived, isActiveSession, shortcutKeys: input.archiveShortcutKeys },
          onEmit: { Toggled: () => input.onToggleArchive },
        })
      : null,
    showOwnerControls && input.showFork === true && onFork !== undefined
      ? ForkButton(h, {
          props: { disabled: input.forkDisabled },
          onEmit: { Forked: () => onFork },
        })
      : null,
  )
}
