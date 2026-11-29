import { Island } from '../effect-ui/Island'
import { BypassPermissionsDialog as BypassPermissionsDialogUi } from './bypass-permissions-dialog.ui'

export interface BypassPermissionsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (timeoutMinutes: number | null) => void
  sessionCount?: number
  /** Optional hotkey scope for proper scope-based hotkey handling */
  hotkeyScope?: string
}

export function BypassPermissionsDialog({
  open,
  onOpenChange,
  onConfirm,
  sessionCount,
  hotkeyScope,
}: BypassPermissionsDialogProps) {
  return (
    <Island
      component={BypassPermissionsDialogUi}
      props={{ open, sessionCount, hotkeyScope }}
      onEmit={(event) => {
        if (event._tag === 'Confirmed') {
          onConfirm(null)
          return
        }
        onOpenChange(false)
      }}
    />
  )
}
