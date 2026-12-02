import { Folder, type IconNode, Pencil } from 'lucide'

import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'

// `useTaskEditActions` as the two actions it registered. The hook drove the TaskSummary editors through a ref: pass
// the callbacks that start them (the owner's messages), which may do nothing while the summary is not shown. See
// `useTaskArchiveAction.ui` for how to register them and why the icons are lucide data.
export const taskEditActions = (input: {
	readonly canEditTask: boolean
	readonly startEditName: () => void
	readonly startEditDirectory: () => void
}): ReadonlyArray<{
	readonly action: Omit<CommandPaletteAction, 'icon'>
	readonly icon: readonly [string, IconNode]
}> => [
	{
		action: {
			id: 'rename-task',
			label: 'Rename Task',
			shortcut: hotkeysCatalog.taskDetail.shortcuts.rename.display,
			enabled: input.canEditTask,
			onSelect: input.startEditName,
		},
		icon: ['Pencil', Pencil],
	},
	{
		action: {
			id: 'edit-working-directory',
			label: 'Edit Working Directory',
			shortcut: hotkeysCatalog.taskDetail.shortcuts.editDirectory.display,
			enabled: input.canEditTask,
			onSelect: input.startEditDirectory,
		},
		icon: ['Folder', Folder],
	},
]
