import type { Html } from '@effect/ui/html'
import type { CodingAgent } from '@humanlayer/schemas/coding-agent'

import type { PermissionsMode, PermissionsModeNoBypass } from '../constants/permission-modes'
import { BypassButton } from './action-buttons/bypass-button.ui'
import { PermissionModeButton } from './action-buttons/permission-mode-button.ui'

// `DraftActionButtons(h, { bypassEnabled, onToggleBypass: msg, permissionsMode, onPermissionModeChange: (mode) => msg, codingAgent? })`.
export const DraftActionButtons = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly bypassEnabled: boolean
    readonly bypassTimeoutConfiguredMinutes?: number | null | undefined
    readonly onToggleBypass: Msg
    readonly permissionsMode: PermissionsMode
    readonly onPermissionModeChange: (mode: PermissionsModeNoBypass) => Msg
    readonly codingAgent?: CodingAgent | undefined
  },
) =>
  h.div.class('flex items-center gap-1').children(
    BypassButton(h, {
      props: { enabled: input.bypassEnabled },
      onEmit: { Toggled: () => input.onToggleBypass },
    }),
    PermissionModeButton(h, {
      props: {
        value: input.permissionsMode,
        disabled: input.codingAgent !== undefined && input.codingAgent !== 'claude',
        disabledTooltip: 'Auto-Accept only available for claude code sessions',
      },
      onEmit: { Picked: ({ mode }) => input.onPermissionModeChange(mode) },
    }),
  )
