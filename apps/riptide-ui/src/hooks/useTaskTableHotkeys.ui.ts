import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Stream } from 'effect'

import type { TableTask } from '@/components/task-table/TaskTable.ui'
import { type HotkeyOptions, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	archiveAdoptionHotkeyStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
	showArchiveAdoptionToastEffect,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { copyTaskDeepLink } from '@/utils/sharing-links'

// What a task-table hotkey asked for. The presses that act on the focused task carry its id, read at the press: look it
// up in the table's tasks and do nothing when it is not there, as the hook's `tasks.find(...)` did.
export type TaskTableHotkeyAction = Data.TaggedEnum<{
	FocusNext: {}
	FocusPrevious: {}
	FocusFirst: {}
	FocusLast: {}
	Activate: { readonly taskId: string }
	Archive: { readonly taskId: string }
	CopyUrl: { readonly taskId: string }
	ExplainArchiveBinding: {}
}>

export const TaskTableHotkeyAction = Data.taggedEnum<TaskTableHotkeyAction>()

// The hook's `focusedTaskId !== null`, as a Stream of its boolean (the Model field starts at `readHasFocusedTask()`).
export const hasFocusedTaskStream = (): Stream.Stream<boolean> =>
	zustandStream(useFocusStore, (state) => state.focusedTaskId !== null)

export const readHasFocusedTask = (): boolean => useFocusStore.getState().focusedTaskId !== null

const SCOPES = [HOTKEY_SCOPES.SESSIONS_LIST]

const press = (keys: string, options: HotkeyOptions, action: TaskTableHotkeyAction) =>
	hotkeyStream(keys, options).pipe(Stream.map(() => action))

const focusedPress = (keys: string, options: HotkeyOptions, action: (taskId: string) => TaskTableHotkeyAction) =>
	hotkeyStream(keys, options).pipe(
		Stream.flatMap(() => {
			const taskId = useFocusStore.getState().focusedTaskId
			return taskId === null ? Stream.empty : Stream.make(action(taskId))
		}),
	)

// `useTaskTableHotkeys({ tasks, onActivate, onArchive })` as one Stream of actions, keyed on the primitives:
//   Subscription.make('task-table-hotkeys', [binding, hasTasks, hasFocus, canArchive],
//     ([binding, hasTasks, hasFocus, canArchive]) =>
//       taskTableHotkeyStream({ binding, hasTasks, hasFocus, canArchive }).pipe(Stream.map(toMessage)))
// `hasTasks` is `tasks.length > 0`, `hasFocus` is `hasFocusedTaskStream()`, `canArchive` is `onArchive !== undefined`
// and `binding` the Archive binding (`archiveBindingStream()`). Run the focus moves and the copy with
// `runTaskTableFocusAction` and `copyFocusedTaskUrl`; `Activate` and `Archive` are the caller's callbacks.
export const taskTableHotkeyStream = (input: {
	readonly binding: ArchiveKeybinding
	readonly hasTasks: boolean
	readonly hasFocus: boolean
	readonly canArchive: boolean
}): Stream.Stream<TaskTableHotkeyAction> => {
	const { binding, hasTasks, hasFocus, canArchive } = input
	const streams: Stream.Stream<TaskTableHotkeyAction>[] = []
	if (hasTasks) {
		const options: HotkeyOptions = { scopes: SCOPES, preventDefault: true }
		const vimOptions: HotkeyOptions = { ...options, enableOnFormTags: false }
		streams.push(
			press('j', options, TaskTableHotkeyAction.FocusNext()),
			press('k', options, TaskTableHotkeyAction.FocusPrevious()),
			press('g>g', vimOptions, TaskTableHotkeyAction.FocusFirst()),
			press('shift+g', vimOptions, TaskTableHotkeyAction.FocusLast()),
		)
	}
	if (hasFocus) {
		const options: HotkeyOptions = { scopes: SCOPES, preventDefault: true }
		const formOptions: HotkeyOptions = { ...options, enableOnFormTags: false }
		streams.push(
			focusedPress('enter', options, (taskId) => TaskTableHotkeyAction.Activate({ taskId })),
			focusedPress(hotkeysCatalog.global.shortcuts.copyPrimaryUrl.reactHotkeys, formOptions, (taskId) =>
				TaskTableHotkeyAction.CopyUrl({ taskId }),
			),
		)
		if (canArchive) {
			streams.push(
				archiveHotkeyStream(binding, formOptions).pipe(
					Stream.flatMap(() => {
						const taskId = useFocusStore.getState().focusedTaskId
						return taskId === null ? Stream.empty : Stream.make(TaskTableHotkeyAction.Archive({ taskId }))
					}),
				),
			)
			if (archiveFallbackEnabled(binding, true)) {
				streams.push(
					archiveAdoptionHotkeyStream(formOptions).pipe(
						Stream.map(() => TaskTableHotkeyAction.ExplainArchiveBinding()),
					),
				)
			}
		}
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}

// The hook's `focusTask`: focus the row and keep it visible during keyboard navigation.
const focusTask = (taskId: string) =>
	Effect.sync(() => {
		useFocusStore.getState().setFocusedTaskId(taskId, 'keyboard')
		document.querySelector(`[data-task-id="${taskId}"]`)?.scrollIntoView({ behavior: 'instant', block: 'nearest' })
	})

const focusAt = (tasks: readonly TableTask[], index: number) => {
	const task = tasks[index]
	return task === undefined ? Effect.void : focusTask(task.id)
}

// The effect of `FocusNext`, `FocusPrevious`, `FocusFirst` and `FocusLast` for a Command body (the rest do nothing).
export const runTaskTableFocusAction = (
	action: TaskTableHotkeyAction,
	tasks: readonly TableTask[],
): Effect.Effect<void> =>
	Effect.suspend(() => {
		const currentIndex = tasks.findIndex((task) => task.id === useFocusStore.getState().focusedTaskId)
		return TaskTableHotkeyAction.$match(action, {
			FocusNext: () => focusAt(tasks, currentIndex >= tasks.length - 1 ? 0 : currentIndex + 1),
			FocusPrevious: () => focusAt(tasks, currentIndex <= 0 ? tasks.length - 1 : currentIndex - 1),
			FocusFirst: () => focusAt(tasks, 0),
			FocusLast: () => focusAt(tasks, tasks.length - 1),
			Activate: () => Effect.void,
			Archive: () => Effect.void,
			CopyUrl: () => Effect.void,
			ExplainArchiveBinding: () => Effect.void,
		})
	})

// The effect of `CopyUrl`, for a Command body.
export const copyFocusedTaskUrl = (tasks: readonly TableTask[], taskId: string): Effect.Effect<void> => {
	const task = tasks.find((candidate) => candidate.id === taskId)
	if (!task || task.is_draft) {
		return Effect.void
	}
	return Effect.tryPromise(() => copyTaskDeepLink(task.id)).pipe(Effect.ignore)
}

export const explainArchiveBinding: Effect.Effect<void> = showArchiveAdoptionToastEffect
