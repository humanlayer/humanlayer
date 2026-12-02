import { type IconNode, Link } from 'lucide'

import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { copyTaskDeepLink } from '@/utils/sharing-links'

// `useTaskCopyUrlAction` as the action it registered; always enabled. See `useTaskArchiveAction.ui` for how to
// register it and why the icon is lucide data.
export const copyTaskUrlAction = (
	taskId: string,
): { readonly action: Omit<CommandPaletteAction, 'icon'>; readonly icon: readonly [string, IconNode] } => ({
	action: {
		id: 'copy-task-url',
		label: 'Copy Task URL',
		shortcut: hotkeysCatalog.taskDetail.shortcuts.copyPrimaryUrl.display,
		onSelect: () => {
			void copyTaskDeepLink(taskId)
		},
	},
	icon: ['Link', Link],
})
