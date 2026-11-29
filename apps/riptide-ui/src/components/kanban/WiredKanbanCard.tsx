import type { KanbanCardModel } from '@humanlayer/ui/components/kanban'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { FolderArchive, Link as LinkIcon, Pencil } from 'lucide-react'
import { useId } from 'react'

import { WiredKanbanCard as WiredKanbanCardUi, WiredKanbanCardEvents } from './WiredKanbanCard.ui'

const PALETTE_ICONS = { archive: FolderArchive, rename: Pencil, link: LinkIcon }

/**
 * Deliberate per-card wired boundary.
 *
 * Runs its own live query for this task's unresolved artifact comments (keyed by
 * `task_id`) so that comment churn (add / resolve / delete / reply) re-renders
 * only the affected card rather than forcing the board/columns to re-derive. The
 * board, columns, and presentational `KanbanCard` stay pure.
 */
export function WiredKanbanCard({
	card,
	onArchiveTask,
	onRenameTask,
	onForceArchiveTask,
	onForceRenameTask,
}: {
	card: KanbanCardModel
	/**
	 * Owner-gated archive handler. Truthy presence signals the current user may archive
	 * this task; omit (or pass `undefined`) when they cannot.
	 */
	onArchiveTask?: (taskId: string) => void
	/**
	 * Owner-gated rename handler. Truthy presence signals the current user may rename
	 * this task; omit (or pass `undefined`) when they cannot.
	 */
	onRenameTask?: (taskId: string) => void
	/**
	 * Admin force-archive handler. Truthy presence signals the current user is an admin
	 * who does not own this task; omit (or pass `undefined`) when they cannot.
	 */
	onForceArchiveTask?: (taskId: string) => void
	/**
	 * Admin force-rename handler. Truthy presence signals the current user is an admin
	 * who does not own this task; omit (or pass `undefined`) when they cannot.
	 */
	onForceRenameTask?: (taskId: string) => void
}) {
	const islandKey = useId()
	return (
		<Island
			component={WiredKanbanCardUi}
			props={{
				card,
				canArchive: !!onArchiveTask,
				canRename: !!onRenameTask,
				canForceArchive: !!onForceArchiveTask,
				canForceRename: !!onForceRenameTask,
				paletteIcons: PALETTE_ICONS,
			}}
			onEmit={(event) =>
				WiredKanbanCardEvents.match(event, {
					RequestedArchiveTask: ({ taskId }) => onArchiveTask?.(taskId),
					RequestedRenameTask: ({ taskId }) => onRenameTask?.(taskId),
					RequestedForceArchiveTask: ({ taskId }) => onForceArchiveTask?.(taskId),
					RequestedForceRenameTask: ({ taskId }) => onForceRenameTask?.(taskId),
				})
			}
			islandKey={islandKey}
		/>
	)
}
