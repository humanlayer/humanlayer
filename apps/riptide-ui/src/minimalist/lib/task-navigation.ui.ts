import { Effect, Stream } from 'effect'

import { navigate, routerStateStream } from '@/effect-ui/router.ui'

import type { TaskNavigationSearch } from './task-navigation'
import type { PanelTab } from './thread-panel'

// `useTaskNavigation(...).search` as a Stream: the location's search, as the router parsed it.
export const taskNavigationSearchStream = (): Stream.Stream<TaskNavigationSearch> =>
	// SAFETY: the router parses search params into an object, as the hook assumed.
	routerStateStream((state) => state.location.search as TaskNavigationSearch)

// `useTaskNavigation(...).relink` as a Stream.
export const taskRelinkStream = (): Stream.Stream<number | undefined> =>
	routerStateStream((state) => (state.location.state as { relink?: number }).relink)

const go = (taskId: string | null, next: TaskNavigationSearch): Effect.Effect<void> =>
	taskId ? navigate({ to: '/tasks/$taskId', params: { taskId }, search: next }) : Effect.void

// `open(tab, file)`, for a Command body. `search` is the latest `taskNavigationSearchStream()` value.
export const openTaskTab = (input: {
	taskId: string | null
	sessionId?: string
	search: TaskNavigationSearch
	tab: PanelTab
	file?: string
}): Effect.Effect<void> => {
	const { taskId, sessionId, search, tab, file } = input
	if (tab === 'pr') {
		return go(taskId, { ...search, session: sessionId, pr: true })
	}
	if (tab === 'review') {
		return go(taskId, { session: sessionId, view: 'changes', diffFileId: file })
	}
	return go(taskId, { session: sessionId, artifactId: tab.slice('artifact:'.length) })
}

// `closePr()`, for a Command body.
export const closeTaskPr = (input: {
	taskId: string | null
	sessionId?: string
	search: TaskNavigationSearch
}): Effect.Effect<void> => go(input.taskId, { ...input.search, session: input.sessionId, pr: undefined })

// `selectSession(id)`, for a Command body.
export const selectTaskSession = (taskId: string | null, sessionId: string): Effect.Effect<void> =>
	go(taskId, { session: sessionId })
