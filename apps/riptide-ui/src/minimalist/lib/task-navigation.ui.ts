import type { Session } from '@humanlayer/db/tables/sessions'
import { Effect, Stream } from 'effect'

import { navigate, routerStateStream } from '@/effect-ui/router.ui'
import { toMs } from '@/minimalist/lib/format'

import type { PanelTab } from './thread-panel.ui'

export type TaskNavigationSearch = {
	session?: string
	artifactId?: string
	commentId?: string
	comment?: string
	diffFileId?: string
	diffCommentId?: string
	focus?: 'workspace'
	view?: 'changes'
	pr?: boolean
}

const SESSION_KEY = 'hl-min-task-session:'

export function rememberedSession(taskId: string): string | null {
	try {
		return localStorage.getItem(`${SESSION_KEY}${taskId}`)
	} catch {
		return null
	}
}

export function rememberSession(taskId: string, sessionId: string) {
	try {
		localStorage.setItem(`${SESSION_KEY}${taskId}`, sessionId)
	} catch {
		// Navigation still works when storage is unavailable.
	}
}

/** Explicit history links may name an archived session; ordinary landing never does. */
export function chooseTaskSession(sessions: readonly Session[], explicit?: string, remembered?: string | null) {
	if (explicit) return sessions.find((session) => session.id === explicit) ?? null
	const active = sessions.filter((session) => !session.archived && session.status !== 'draft')
	return (
		active.find((session) => session.id === remembered) ??
		[...active].sort(
			(a, b) =>
				Math.max(toMs(b.last_activity_at), toMs(b.updated_at), toMs(b.created_at)) -
				Math.max(toMs(a.last_activity_at), toMs(a.updated_at), toMs(a.created_at)),
		)[0] ??
		null
	)
}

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
