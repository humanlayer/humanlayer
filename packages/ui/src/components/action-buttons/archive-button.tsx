import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ArchiveButton as ArchiveButtonUi } from './archive-button.ui'

export interface ArchiveButtonProps {
  isArchived: boolean
  isActiveSession: boolean
  onToggle: () => void
  /**
   * Keycaps shown in the tooltip, one `<kbd>` per entry (e.g. `['⌘', 'E']`).
   * Defaults to the plain `e` binding.
   */
  shortcutKeys?: readonly string[] | undefined
}

export function ArchiveButton({ isArchived, isActiveSession, onToggle, shortcutKeys }: ArchiveButtonProps) {
  return (
    <Island
      component={ArchiveButtonUi}
      props={{ isArchived, isActiveSession, shortcutKeys }}
      onEmit={() => onToggle()}
    />
  )
}
