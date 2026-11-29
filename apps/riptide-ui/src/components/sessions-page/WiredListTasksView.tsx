import { Island } from '@humanlayer/ui/effect-ui/Island'
import { FolderArchive, Link as LinkIcon } from 'lucide-react'

import type { TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'

import { WiredListTasksView as WiredListTasksViewUi } from './WiredListTasksView.ui'

// The palette's `icon` is a React component until the palette is ported.
const PALETTE_ICONS: TaskTablePaletteIcons = { archive: FolderArchive, link: LinkIcon }

/**
 * The List layout of the Tasks tab: the same scoped task set the Board shows,
 * rendered as one recency-sorted table. Owns its data, focus, hotkeys,
 * archive-with-undo (cascading to the task's sessions), and the permissions
 * dialog. Archive and share are offered only for rows the user owns.
 */
export function WiredListTasksView() {
	return <Island component={WiredListTasksViewUi} props={{ paletteIcons: PALETTE_ICONS }} />
}
