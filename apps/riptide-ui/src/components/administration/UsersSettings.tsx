import { Island } from '@humanlayer/ui/effect-ui/Island'

import { UsersSettings as UsersSettingsUi } from './UsersSettings.ui'

interface UsersSettingsProps {
	selectedUserId?: string
	onSelectedUserIdChange: (userId: string | undefined) => void
}

export function UsersSettings({ selectedUserId, onSelectedUserIdChange }: UsersSettingsProps) {
	return (
		<Island
			component={UsersSettingsUi}
			props={{ selectedUserId }}
			onEmit={(event) => onSelectedUserIdChange(event.userId ?? undefined)}
		/>
	)
}
