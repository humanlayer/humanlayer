import { Data, Stream } from 'effect'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'

import type { HotkeyScope } from './hotkeys/scopes'

// What a task-table hotkey asked for. `Activate` carries the focused task id: look it up in the table's tasks and do
// nothing when it is not there, as the hook's `focusedTask` (null when not found) did.
export type TaskTableHotkeyAction = Data.TaggedEnum<{
	FocusNext: {}
	FocusPrevious: {}
	Activate: { readonly taskId: string }
}>

export const TaskTableHotkeyAction = Data.taggedEnum<TaskTableHotkeyAction>()

// The hook's `focusedTask` / `hasFocus` return values, for the view and the Command that handles `Activate`.
export const focusedTaskOf = <T extends { readonly id: string }>(
	tasks: readonly T[],
	focusedTaskId: string | null,
): T | null => tasks.find((task) => task.id === focusedTaskId) ?? null

// `useTaskTableHotkeys({ tasks, focusedTaskId, scope, enabled, onFocusNext, onFocusPrevious, onActivateTask })` as one
// Stream of actions, keyed on the primitives:
//   Subscription.make('task-table-hotkeys', [scope, enabled, focusedTaskId],
//     ([scope, enabled, focusedTaskId]) =>
//       taskTableHotkeyStream({ scope, enabled, focusedTaskId }).pipe(Stream.map(toMessage)))
// `enabled` defaults to true as in the hook; `hasFocus` is `focusedTaskId !== null`.
export const taskTableHotkeyStream = (input: {
	readonly scope: HotkeyScope
	readonly enabled?: boolean | undefined
	readonly focusedTaskId: string | null
}): Stream.Stream<TaskTableHotkeyAction> => {
	const { scope, enabled = true, focusedTaskId } = input
	if (!enabled) {
		return Stream.empty
	}
	const options = { scopes: [scope] }
	const streams: Stream.Stream<TaskTableHotkeyAction>[] = [
		hotkeyStream('j', options).pipe(Stream.map(() => TaskTableHotkeyAction.FocusNext())),
		hotkeyStream('k', options).pipe(Stream.map(() => TaskTableHotkeyAction.FocusPrevious())),
	]
	if (focusedTaskId !== null) {
		streams.push(
			hotkeyStream('enter', options).pipe(
				Stream.map(() => TaskTableHotkeyAction.Activate({ taskId: focusedTaskId })),
			),
		)
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}
