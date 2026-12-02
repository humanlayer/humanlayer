import { Effect } from 'effect'
import type { IconNode } from 'lucide'

import { useNavigationHistoryStore } from '@/hooks/stores/navigationHistoryStore'
import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import type { KeybindingDisplays } from '@/hotkeysCatalog'

import { archiveTaskAction } from './useTaskArchiveAction.ui'
import { copyTaskUrlAction } from './useTaskCopyUrlAction.ui'
import { createSessionInTaskAction } from './useTaskCreateSessionAction.ui'
import type { TaskDetailTask, taskDetailDataOf } from './useTaskDetailData.ui'
import { taskEditActions } from './useTaskEditActions.ui'
import { openWorkingDirectoryAction, toggleTerminalAction } from './useTaskTerminal.ui'

// `useTaskDetailPageState({ taskId, from })` composed the task detail hooks; the page that owns the state composes their
// ports the same way, each as the Streams and Command bodies its own file documents:
//   - `recordTaskVisitEffect(taskId)` once, from a Command that `init` issues (`useRecordNavigationVisit` was a mount effect).
//   - `useTaskDetailData.ui`: its Subscriptions and `taskDetailDataOf({...})` give `data` (and `data.task`).
//   - `useTaskSessionsTable.ui`: the table's handlers and `taskSessionsHotkeyStream` (`sessionsTable`); `handleCreateSession`
//     is `createSession(taskId)`.
//   - `useTaskTerminal.ui`: `terminalOpenStream`, the hotkeys and toggles (`terminal`).
//   - `useTaskArchive.ui`: `archiveTask({ task, sessions })` is `onArchiveTask` (`handleArchiveTask`).
//   - `taskDetailPaletteActions(...)` below: the seven palette actions the hooks registered, in their registration order.
// The hook's `taskSummaryRef` has no port: the owner's `startEditName` and `startEditDirectory` are what the actions run (see
// `useTaskEditActions.ui`). `TaskDetailData` is the type of `data` (`LoadedTaskDetailPageState['data']`).

// The type of the page's `data`: what `taskDetailDataOf` returns.
export type TaskDetailData = ReturnType<typeof taskDetailDataOf>

// `useRecordNavigationVisit(taskId, 'task')`: a mount effect, so a Command body run once.
export const recordTaskVisitEffect = (taskId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		useNavigationHistoryStore.getState().recordVisit(taskId, 'task')
	})

export interface TaskDetailPaletteAction {
	readonly action: Omit<CommandPaletteAction, 'icon'>
	readonly icon: readonly [string, IconNode]
}

// The palette actions of the page, in the order the hooks registered them: `useTaskTerminal` (Toggle Terminal, Open Working
// Directory in Editor), `useTaskArchiveAction`, `useTaskCopyUrlAction`, `useTaskCreateSessionAction` and `useTaskEditActions`.
// Register each one whose `action.enabled` is not `false` with `commandPaletteSelectionStream` or
// `commandPaletteActionStream` (`@/hooks/useCommandPaletteAction.ui`), as `useTaskArchiveAction.ui` explains.
export const taskDetailPaletteActions = (input: {
	readonly taskId: string
	readonly canEditTask: boolean
	readonly canCreateSession: boolean
	readonly keybindingDisplays: KeybindingDisplays
	readonly toggleTerminal: () => void
	readonly openWorkingDirectory: () => void
	readonly archiveTask: () => void
	readonly createSession: () => void
	readonly startEditName: () => void
	readonly startEditDirectory: () => void
	readonly resolvedWorkingDirectory: string | null
}): ReadonlyArray<TaskDetailPaletteAction> => [
	toggleTerminalAction({ canEditTask: input.canEditTask, onSelect: input.toggleTerminal }),
	openWorkingDirectoryAction({
		resolvedWorkingDirectory: input.resolvedWorkingDirectory,
		onSelect: input.openWorkingDirectory,
	}),
	archiveTaskAction({
		canEditTask: input.canEditTask,
		onArchiveTask: input.archiveTask,
		keybindingDisplays: input.keybindingDisplays,
	}),
	copyTaskUrlAction(input.taskId),
	createSessionInTaskAction({ canCreateSession: input.canCreateSession, onCreateSession: input.createSession }),
	...taskEditActions({
		canEditTask: input.canEditTask,
		startEditName: input.startEditName,
		startEditDirectory: input.startEditDirectory,
	}),
]

// The page state's identity and its data: `task` is `data.task`, undefined until the task has synced.
export const taskDetailPageStateOf = <Data extends { readonly task: TaskDetailTask | undefined }>(input: {
	readonly taskId: string
	readonly data: Data
}) => ({ taskId: input.taskId, task: input.data.task, data: input.data })
