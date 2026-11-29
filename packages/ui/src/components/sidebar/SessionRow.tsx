import { memo } from 'react'

import { Island } from '../../effect-ui/Island'
import { SessionRow as SessionRowUi, SessionRowEvents } from './SessionRow.ui'
import type { SidebarSession } from './types'

export interface SessionRowProps {
	session: SidebarSession
	isSelected: boolean
	isFocused: boolean
	nested: boolean
	projectTree?: boolean
	// Show a cloud icon at the right edge of the name cell (session runs on a non-colocated host)
	showHostIndicator?: boolean
	onSelect: () => void
	onRename: () => void
	onCopyDeepLink: () => void
	onArchive?: () => void
}

export const SessionRow = memo(function SessionRow({
	session,
	isSelected,
	isFocused,
	nested,
	projectTree = false,
	showHostIndicator,
	onSelect,
	onRename,
	onCopyDeepLink,
	onArchive,
}: SessionRowProps) {
	return (
		<Island
			component={SessionRowUi}
			props={{
				session,
				isSelected,
				isFocused,
				nested,
				projectTree,
				showHostIndicator,
				canArchive: onArchive !== undefined,
			}}
			onEmit={(event) =>
				SessionRowEvents.match(event, {
					Selected: () => onSelect(),
					Renamed: () => onRename(),
					CopiedDeepLink: () => onCopyDeepLink(),
					Archived: () => onArchive?.(),
				})
			}
		/>
	)
})
