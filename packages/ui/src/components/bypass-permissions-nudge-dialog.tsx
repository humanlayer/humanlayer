import { Island } from '../effect-ui/Island'
import { BypassPermissionsNudgeDialog as BypassPermissionsNudgeDialogUi } from './bypass-permissions-nudge-dialog.ui'

export interface BypassPermissionsNudgeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (timeoutMinutes: number | null) => void
  sessionCount?: number
  /** Optional hotkey scope for proper scope-based hotkey handling */
  hotkeyScope?: string
  /** Called with true on confirm if the "Don't show me this again" checkbox is checked. */
  onSilencedChange?: (silenced: boolean) => void
}

export function BypassPermissionsNudgeDialog({
  open,
  onOpenChange,
  onConfirm,
  sessionCount,
  hotkeyScope,
  onSilencedChange,
}: BypassPermissionsNudgeDialogProps) {
  return (
    <Island
      component={BypassPermissionsNudgeDialogUi}
      props={{ open, sessionCount, hotkeyScope }}
      onEmit={(event) => {
        if (event._tag === 'Confirmed') {
          onConfirm(null)
          return
        }
        if (event._tag === 'Silenced') {
          onSilencedChange?.(true)
          return
        }
        onOpenChange(false)
      }}
    />
  )
}
