import { Island } from '@humanlayer/ui/effect-ui/Island'

import { BypassButton as BypassButtonUi } from './bypass-button.ui'

export interface BypassButtonProps {
  enabled: boolean
  onToggle: () => void
  disabled?: boolean
  disabledTooltip?: string
}

export function BypassButton({ enabled, onToggle, disabled, disabledTooltip }: BypassButtonProps) {
  return (
    <Island
      component={BypassButtonUi}
      props={{ enabled, disabled, disabledTooltip }}
      onEmit={() => onToggle()}
    />
  )
}
