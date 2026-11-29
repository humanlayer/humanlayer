import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ForkButton as ForkButtonUi } from './fork-button.ui'

export interface ForkButtonProps {
  onFork: () => void
  disabled?: boolean
}

export function ForkButton({ onFork, disabled }: ForkButtonProps) {
  return <Island component={ForkButtonUi} props={{ disabled }} onEmit={() => onFork()} />
}
