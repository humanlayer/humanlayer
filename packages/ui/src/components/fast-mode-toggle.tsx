import { Island } from '../effect-ui/Island'
import { FastModeToggle as FastModeToggleUi } from './fast-mode-toggle.ui'

export interface FastModeToggleProps {
  enabled: boolean
  onToggle: (next: boolean) => void
  disabled?: boolean
  className?: string
}

export function FastModeToggle({ enabled, onToggle, disabled, className }: FastModeToggleProps) {
  return (
    <Island
      component={FastModeToggleUi}
      props={{ enabled, disabled, className }}
      onEmit={(event) => onToggle(event.next)}
    />
  )
}
