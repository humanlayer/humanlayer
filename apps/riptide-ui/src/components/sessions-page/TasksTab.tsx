import { Island } from '@humanlayer/ui/effect-ui/Island'
import { FolderArchive, Link as LinkIcon, List, Pencil, SquareKanban } from 'lucide-react'

import { TasksTab as TasksTabUi, type TasksTabPaletteIcons } from './TasksTab.ui'

// The palette's `icon` is a React component until the palette is ported.
const PALETTE_ICONS: TasksTabPaletteIcons = {
	switchToBoard: SquareKanban,
	switchToList: List,
	board: { archive: FolderArchive, rename: Pencil, link: LinkIcon },
	list: { archive: FolderArchive, link: LinkIcon },
}

/**
 * The Tasks tab shell. It reads the persisted layout, resolves the
 * first-run Create Task state once for both layouts, and mounts exactly one
 * wired layout — the unmounted one runs no query.
 */
export function TasksTab() {
	return <Island component={TasksTabUi} props={{ paletteIcons: PALETTE_ICONS }} />
}
