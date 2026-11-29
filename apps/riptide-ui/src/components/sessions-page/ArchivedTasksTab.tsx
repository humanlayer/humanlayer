import { Island } from '@humanlayer/ui/effect-ui/Island'
import { FolderArchive, Link as LinkIcon } from 'lucide-react'

import type { TableTask } from '@/components/task-table/TaskTable'
import type { TaskTablePaletteIcons } from '@/components/task-table/TaskTable.ui'

import { ArchivedTasksTab as ArchivedTasksTabUi, ArchivedTasksTabEvents } from './ArchivedTasksTab.ui'

export interface ArchivedTasksTabProps {
	tasks: TableTask[]
	onActivateTask: (task: TableTask) => void
	onFocusArchivedTask: (task: TableTask) => void
	onBlurArchivedTask: () => void
}

// The palette's `icon` is a React component until the palette is ported.
const PALETTE_ICONS: TaskTablePaletteIcons = { archive: FolderArchive, link: LinkIcon }

export function ArchivedTasksTab({
	tasks,
	onActivateTask,
	onFocusArchivedTask,
	onBlurArchivedTask,
}: ArchivedTasksTabProps) {
	const withTask = (taskId: string, run: (task: TableTask) => void) => {
		const task = tasks.find((candidate) => candidate.id === taskId)
		if (task) {
			run(task)
		}
	}

	return (
		<Island
			component={ArchivedTasksTabUi}
			props={{ tasks, paletteIcons: PALETTE_ICONS }}
			onEmit={(event) =>
				ArchivedTasksTabEvents.match(event, {
					ClickedTask: ({ taskId }) => withTask(taskId, onActivateTask),
					EnteredTask: ({ taskId }) => withTask(taskId, onFocusArchivedTask),
					LeftTask: () => onBlurArchivedTask(),
				})
			}
		/>
	)
}
