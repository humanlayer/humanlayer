import { Island } from '../effect-ui/Island'
import {
  MultiplayerPromptingEnableDialog as MultiplayerPromptingEnableDialogUi,
  MultiplayerPromptingEnableDialogEvents,
} from './multiplayer-prompting-enable-dialog.ui'

export interface MultiplayerPromptingEnableDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  isPending?: boolean
  hotkeyScope?: string
}

export function MultiplayerPromptingEnableDialog({
  open,
  onOpenChange,
  onConfirm,
  isPending = false,
  hotkeyScope,
}: MultiplayerPromptingEnableDialogProps) {
  return (
    <Island
      component={MultiplayerPromptingEnableDialogUi}
      props={{ open, isPending, hotkeyScope }}
      onEmit={(event) =>
        MultiplayerPromptingEnableDialogEvents.match(event, {
          Confirmed: () => onConfirm(),
          RequestedClose: () => onOpenChange(false),
        })
      }
    />
  )
}
