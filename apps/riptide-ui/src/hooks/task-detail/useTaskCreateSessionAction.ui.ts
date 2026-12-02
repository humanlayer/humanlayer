import { type IconNode, Plus } from 'lucide'

import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'

// `useTaskCreateSessionAction` as the action it registered. See `useTaskArchiveAction.ui` for how to register it and
// why the icon is lucide data.
export const createSessionInTaskAction = (input: {
	readonly canCreateSession: boolean
	readonly onCreateSession: () => void
}): { readonly action: Omit<CommandPaletteAction, 'icon'>; readonly icon: readonly [string, IconNode] } => ({
	action: {
		id: 'create-session-in-task',
		label: 'Create Session in Task',
		shortcut: hotkeysCatalog.taskDetail.shortcuts.createSession.display,
		enabled: input.canCreateSession,
		onSelect: input.onCreateSession,
	},
	icon: ['Plus', Plus],
})
