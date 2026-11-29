import { Island } from '@humanlayer/ui/effect-ui/Island'
import { FolderArchive, Link as LinkIcon, Pencil } from 'lucide-react'

import { WiredBoardTasksView as WiredBoardTasksViewUi } from './WiredBoardTasksView.ui'

const PALETTE_ICONS = { archive: FolderArchive, rename: Pencil, link: LinkIcon }

/**
 * The Board layout of the Tasks tab. Reads/writes `taskViewPreferencesStore`,
 * renders the pure `TaskViewControls` above the pure read-only `KanbanBoard`,
 * pushes the shared task scope into the kanban columns, and mounts keyboard
 * navigation that is active only while Board is on screen.
 *
 * The first-run Create Task state is resolved by `TasksTab`, so this view always
 * renders its controls even when the current filter shows nothing.
 */
export function WiredBoardTasksView() {
	return <Island component={WiredBoardTasksViewUi} props={{ paletteIcons: PALETTE_ICONS }} />
}
