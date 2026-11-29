import { Island } from '@humanlayer/ui/effect-ui/Island'
import { FolderArchive, Link as LinkIcon } from 'lucide-react'
import type { FC } from 'react'

import type { OrgMember } from '@/hooks/useOrgMembers'

import { TaskTable as TaskTableUi, TaskTableEvents, type TaskTablePaletteIcons } from './TaskTable.ui'

export interface TableTask {
	id: string
	name: string
	lastActivityAt: string
	sessionCount?: number
	created_at?: number | string
	/** Whether this task is archived */
	archived?: boolean
	/** Whether this task is a draft (not yet launched) */
	is_draft?: boolean
	/** Whether this task is shared with the org */
	isSharedWithOrg?: boolean
	/** Whether the current user owns this task */
	isOwner?: boolean
	/** Owner user ID for displaying owner info */
	resource_owner_user_id?: string | null
	/** True if any owned session within this task is currently unread */
	isUnread?: boolean
}

export type TaskFocusCursor = 'task-draft' | 'archived-task'

/**
 * Exactly one focus mode per table: store-backed rows subscribe to the focus
 * store per cursor; controlled focus is for list views and demos that own the
 * focused id themselves (`null` = controlled with nothing focused).
 */
export type TaskTableFocus =
	| { mode: 'store'; cursor: TaskFocusCursor }
	| { mode: 'controlled'; focusedTaskId: string | null }

export interface TaskTableProps {
	tasks: TableTask[]
	/** Optional row groups. Omit to preserve the flat table layout. */
	groups?: ReadonlyArray<{
		id: string
		title: string
		taskIds: readonly string[]
	}>
	focus: TaskTableFocus
	onRowClick: (task: TableTask) => void
	onRowMouseEnter: (task: TableTask) => void
	onRowMouseLeave?: () => void
	className?: string
	/** Hide live status indicators (for Storybook/testing without ElectricProvider) */
	hideLiveIndicators?: boolean
	/** Hide action menu (for archived tasks view) */
	hideActionMenu?: boolean
	/**
	 * Called when user clicks Archive in row menu / runs the "Archive Task" palette action.
	 * Required, but explicitly `null` for views with no archive handler (shared/archived tabs) so the
	 * "no handler" state is expressed intentionally rather than by omitting the prop (`undefined`).
	 */
	onArchiveTask: ((task: TableTask) => void) | null
	/** Opens the session draft launcher with the task and its working directory pre-filled. */
	onCreateSession: ((task: TableTask) => void) | null
	/**
	 * Called when user clicks Manage Permissions in row menu.
	 * Required, but explicitly `null` for views with no permissions handler (draft/archived tabs) so the
	 * "no handler" state is expressed intentionally rather than by omitting the prop (`undefined`).
	 * When `null`, the Manage Permissions row action is not rendered.
	 */
	onManagePermissions: ((task: TableTask) => void) | null
	/** Organization members map for displaying owner names/avatars */
	orgMembers?: Map<string, OrgMember>
}

// The palette's `icon` is a React component until the palette is ported.
const PALETTE_ICONS: TaskTablePaletteIcons = { archive: FolderArchive, link: LinkIcon }

export const TaskTable: FC<TaskTableProps> = ({
	tasks,
	groups,
	focus,
	onRowClick,
	onRowMouseEnter,
	onRowMouseLeave,
	className,
	hideLiveIndicators = false,
	hideActionMenu = false,
	onArchiveTask,
	onCreateSession,
	onManagePermissions,
	orgMembers,
}) => {
	const withTask = (taskId: string, run: (task: TableTask) => void) => {
		const task = tasks.find((candidate) => candidate.id === taskId)
		if (task) {
			run(task)
		}
	}

	return (
		<Island
			component={TaskTableUi}
			props={{
				tasks,
				groups,
				focus,
				className,
				hideLiveIndicators,
				hideActionMenu,
				canArchive: onArchiveTask !== null,
				canCreateSession: onCreateSession !== null,
				canManagePermissions: onManagePermissions !== null,
				orgMembers,
				paletteIcons: PALETTE_ICONS,
			}}
			onEmit={(event) =>
				TaskTableEvents.match(event, {
					ClickedRow: ({ taskId }) => withTask(taskId, onRowClick),
					EnteredRow: ({ taskId }) => withTask(taskId, onRowMouseEnter),
					LeftRow: () => onRowMouseLeave?.(),
					RequestedArchiveTask: ({ taskId }) =>
						withTask(taskId, (task) => {
							onArchiveTask?.(task)
						}),
					RequestedCreateSession: ({ taskId }) =>
						withTask(taskId, (task) => {
							onCreateSession?.(task)
						}),
					RequestedManagePermissions: ({ taskId }) =>
						withTask(taskId, (task) => {
							onManagePermissions?.(task)
						}),
				})
			}
		/>
	)
}
