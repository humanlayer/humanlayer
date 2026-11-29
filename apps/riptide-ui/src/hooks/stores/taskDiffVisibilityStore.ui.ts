import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import type { createTaskDiffVisibilityStore } from './taskDiffVisibilityStore'

export type TaskDiffVisibilityStore = ReturnType<typeof createTaskDiffVisibilityStore>
export type TaskDiffVisibilityState = ReturnType<TaskDiffVisibilityStore['getState']>

// The store `TaskDiffVisibilityStoreProvider` creates (`createTaskDiffVisibilityStore(taskId)`) is passed in as a prop with this Schema.
export const TaskDiffVisibilityStoreSchema = opaque<TaskDiffVisibilityStore>()

// `useTaskDiffVisibilityStore(selector)`: pipe into a Subscription. Select a primitive or a value the store keeps by reference. Actions: `store.getState().revealFile(...)` in a Command.
export const taskDiffVisibilityStream = <A>(
	store: TaskDiffVisibilityStore,
	select: (state: TaskDiffVisibilityState) => A,
): Stream.Stream<A> => zustandStream(store, select)
