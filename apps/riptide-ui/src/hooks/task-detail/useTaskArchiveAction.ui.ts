import { FolderArchive, type IconNode } from 'lucide'

import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import type { KeybindingDisplays } from '@/hotkeysCatalog'

// `useTaskArchiveAction` as the action it registered. Build it in `view`/`update` from the live keybinding displays
// (`keybindingDisplaysStream`) and register it with `commandPaletteActionStream` / `updateCommandPaletteAction`
// from `useCommandPaletteAction.ui`, while the action's `enabled` is not false. The palette's `icon` is a React
// component until the palette is ported, so the icon travels beside the action as lucide data.
export const archiveTaskAction = (input: {
	readonly canEditTask: boolean
	readonly onArchiveTask: () => void
	readonly keybindingDisplays: KeybindingDisplays
}): { readonly action: Omit<CommandPaletteAction, 'icon'>; readonly icon: readonly [string, IconNode] } => ({
	action: {
		id: 'archive-task',
		label: 'Archive Task',
		shortcut: input.keybindingDisplays.archive,
		enabled: input.canEditTask,
		onSelect: input.onArchiveTask,
	},
	icon: ['FolderArchive', FolderArchive],
})
