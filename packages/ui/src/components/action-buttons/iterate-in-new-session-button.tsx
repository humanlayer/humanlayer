import { Island } from '@humanlayer/ui/effect-ui/Island'

import { IterateInNewSessionButton as IterateInNewSessionButtonUi } from './iterate-in-new-session-button.ui'

export interface IterateInNewSessionButtonProps {
  onIterateInNewSession: () => void
  isNarrow: boolean
  /** Collapse to a bare icon — only for very tight widths where even the short label doesn't fit */
  isIconOnly?: boolean
  disabled?: boolean
  shortcut?: string
  className?: string
}

export function IterateInNewSessionButton({
  onIterateInNewSession,
  isNarrow,
  isIconOnly = false,
  disabled,
  shortcut,
  className,
}: IterateInNewSessionButtonProps) {
  return (
    <Island
      component={IterateInNewSessionButtonUi}
      props={{ isNarrow, isIconOnly, disabled, shortcut, className }}
      onEmit={() => onIterateInNewSession()}
    />
  )
}
