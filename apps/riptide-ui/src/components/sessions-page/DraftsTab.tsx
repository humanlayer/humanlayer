import { Island } from '@humanlayer/ui/effect-ui/Island'
import { FolderArchive, Link as LinkIcon } from 'lucide-react'

import type { TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'

import { DraftsTab as DraftsTabUi } from './DraftsTab.ui'

// The palette's `icon` is a React component until the palette is ported.
const PALETTE_ICONS: TaskTablePaletteIcons = { archive: FolderArchive, link: LinkIcon }

/**
 * The Drafts tab on the sessions list page: task drafts and session drafts.
 * Owns its data, the resume/archive draft actions, row actions for the
 * session-draft table, and the cross-table j/k focus navigation.
 */
export function DraftsTab() {
	return <Island component={DraftsTabUi} props={{ paletteIcons: PALETTE_ICONS }} />
}
