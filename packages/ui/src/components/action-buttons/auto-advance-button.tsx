import { Island } from '@humanlayer/ui/effect-ui/Island'

import { AutoAdvanceButton as AutoAdvanceButtonUi } from './auto-advance-button.ui'

export interface AutoAdvanceButtonProps {
  enabled: boolean
  onToggle: () => void
  nextStepName: string
}

export function AutoAdvanceButton({ enabled, onToggle, nextStepName }: AutoAdvanceButtonProps) {
  return <Island component={AutoAdvanceButtonUi} props={{ enabled, nextStepName }} onEmit={() => onToggle()} />
}
