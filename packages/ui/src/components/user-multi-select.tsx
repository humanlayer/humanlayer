import { Island } from '../effect-ui/Island'
import { UserMultiSelect as UserMultiSelectUi } from './user-multi-select.ui'

export interface UserOption {
  id: string
  name: string
  /** Optional secondary line (e.g. email) shown under the name to disambiguate identical display names. */
  description?: string
  avatarUrl?: string
  initials?: string
}

interface UserMultiSelectProps {
  users: UserOption[]
  selectedIds: Set<string>
  onSelectionChange: (selectedIds: Set<string>) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyMessage?: string
  className?: string
  disabled?: boolean
}

export function UserMultiSelect({
  users,
  selectedIds,
  onSelectionChange,
  placeholder,
  searchPlaceholder,
  emptyMessage,
  className,
  disabled,
}: UserMultiSelectProps) {
  return (
    <Island
      component={UserMultiSelectUi}
      props={{
        users,
        selectedIds: [...selectedIds],
        placeholder,
        searchPlaceholder,
        emptyMessage,
        class: className,
        disabled,
      }}
      onEmit={(event) => onSelectionChange(new Set(event.selectedIds))}
    />
  )
}
