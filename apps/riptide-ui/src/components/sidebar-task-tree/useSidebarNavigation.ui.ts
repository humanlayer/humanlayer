import { Mount } from '@effect/ui'
import type { SidebarItem } from '@humanlayer/ui/components/sidebar/types'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { routerStateStream } from '@/effect-ui/router.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'

// `useSidebarNavigation(containerRef)` as the pieces a component wires together. It also returned what
// `useSidebarTaskTreeQuery()` returns (tasks, standaloneSessions, isLoading, isReady): that is `sidebarTaskTreeQueryStream`.
//
// Reads, each a Subscription (Model fields are plain values):
//   Subscription.make('expandedTaskIds', expandedTaskIdsStream.pipe(Stream.map((ids) => Message.ChangedExpandedTaskIds({ ids }))))
//   Subscription.make('routeTaskId', routeTaskIdStream.pipe(Stream.map((taskId) => Message.ChangedRouteTaskId({ taskId }))))
//   Subscription.make('routeSessionId', routeSessionIdStream.pipe(Stream.map((sessionId) => Message.ChangedRouteSessionId({ sessionId }))))
//   Subscription.make('routeSessionTask', [routeSessionId ?? null], ([sessionId]) =>
//     routeSessionTaskIdStream(sessionId ?? undefined).pipe(Stream.map((taskId) => Message.ChangedRouteSessionTaskId({ taskId }))))
// Derived in `view` or `update`: `sidebarNavigationOf({ tasks, standaloneSessions, expandedTaskIds, routeTaskId, sessionTaskId })`.
// Callbacks: `focusNext(navigableItems)`, `focusPrev`, `jumpFirst` and `jumpLast` are Effects for a Command body.
// Scrolling the focused item into view: `container.onMount(ScrollToFocusedSidebarItem())` on the scroll container, or
// `scrollToFocusedSidebarItemStream(container)` inside a mount that does more (an element takes one mount).

export const expandedTaskIdsStream: Stream.Stream<string[]> = zustandStream(
	useSidebarStore,
	(state) => state.expandedTaskIds,
)

type RouteParams = Readonly<Record<string, string | undefined>>

// `useMatch({ from: '/_app/tasks/$taskId', shouldThrow: false })?.params.taskId`.
export const routeTaskIdStream: Stream.Stream<string | undefined> = routerStateStream(
	// SAFETY: the matched route's params carry its path params as strings.
	(state) =>
		(state.matches.find((match) => match.routeId === '/_app/tasks/$taskId')?.params as RouteParams | undefined)
			?.taskId,
)

// `useMatch({ from: '/_app/sessions/$sessionId', shouldThrow: false })?.params.sessionId`.
export const routeSessionIdStream: Stream.Stream<string | undefined> = routerStateStream(
	// SAFETY: the matched route's params carry its path params as strings.
	(state) =>
		(
			state.matches.find((match) => match.routeId === '/_app/sessions/$sessionId')?.params as
				| RouteParams
				| undefined
		)?.sessionId,
)

// The task of the routed session (`routeSessionQuery.data?.[0]?.taskId`); disabled (`undefined`) without a routed session.
export const routeSessionTaskIdStream = (
	routeSessionId: string | undefined,
): Stream.Stream<string | null | undefined> =>
	syncLiveQueryStream((q, { sessionsCollection }) => {
		if (!routeSessionId) {
			return undefined
		}
		return q
			.from({ sessions: sessionsCollection })
			.where(({ sessions }) => eq(sessions.id, routeSessionId))
			.select(({ sessions }) => ({ taskId: sessions.task_id }))
	}).pipe(Stream.map((read) => read.data?.[0]?.taskId))

export interface SidebarNavigationInput {
	readonly tasks: ReadonlyArray<{ readonly id: string; readonly sessions: ReadonlyArray<{ readonly id: string }> }>
	readonly standaloneSessions: ReadonlyArray<{ readonly id: string }>
	readonly expandedTaskIds: string[]
	readonly routeTaskId: string | undefined
	// What `routeSessionTaskIdStream` reported.
	readonly sessionTaskId: string | null | undefined
}

// The hook's `selectedTaskId`, `effectiveExpandedTaskIds` and `navigableItems`.
export const sidebarNavigationOf = (input: SidebarNavigationInput) => {
	const { tasks, standaloneSessions, expandedTaskIds, routeTaskId, sessionTaskId } = input
	const selectedTaskId = routeTaskId ?? sessionTaskId ?? undefined
	const effectiveExpandedTaskIds =
		!selectedTaskId || expandedTaskIds.includes(selectedTaskId)
			? expandedTaskIds
			: [...expandedTaskIds, selectedTaskId]

	const navigableItems: SidebarItem[] = []
	const expandedSet = new Set(effectiveExpandedTaskIds)
	for (const task of tasks) {
		navigableItems.push({ type: 'task', id: task.id })
		if (expandedSet.has(task.id)) {
			for (const session of task.sessions) {
				navigableItems.push({ type: 'session', id: session.id, taskId: task.id })
			}
		}
	}
	for (const session of standaloneSessions) {
		navigableItems.push({ type: 'standalone-session', id: session.id })
	}
	return { selectedTaskId, effectiveExpandedTaskIds, navigableItems }
}

// Scroll lives here instead of focusStore because zustand stores shouldn't do DOM manipulation.
// Subscribe imperatively so cursor movement does not rebuild the tree owner.
export const scrollToFocusedSidebarItemStream = (container: Element): Stream.Stream<never> =>
	heldStream({
		hold: () =>
			useFocusStore.subscribe((state, previousState) => {
				const next = state.focusedSidebarItem
				const previous = previousState.focusedSidebarItem
				if (!next || (next.type === previous?.type && next.id === previous.id)) {
					return
				}
				const selector =
					next.type === 'task'
						? `[data-sidebar-task-id="${CSS.escape(next.id)}"]`
						: `[data-sidebar-session-id="${CSS.escape(next.id)}"]`
				container.querySelector(selector)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
			}),
	})

// The mount form of the above, for the sidebar's scroll container.
export const ScrollToFocusedSidebarItem = Mount.makeStream(
	'app/sidebar/ScrollToFocusedSidebarItem',
	{},
	(container: HTMLElement) => scrollToFocusedSidebarItemStream(container),
)

export const focusNext = (navigableItems: SidebarItem[]): Effect.Effect<void> =>
	Effect.sync(() => {
		useFocusStore.getState().focusNextSidebarItem(navigableItems)
	})

export const focusPrev = (navigableItems: SidebarItem[]): Effect.Effect<void> =>
	Effect.sync(() => {
		useFocusStore.getState().focusPrevSidebarItem(navigableItems)
	})

export const jumpFirst = (navigableItems: SidebarItem[]): Effect.Effect<void> =>
	Effect.sync(() => {
		useFocusStore.getState().focusFirstSidebarItem(navigableItems)
	})

export const jumpLast = (navigableItems: SidebarItem[]): Effect.Effect<void> =>
	Effect.sync(() => {
		useFocusStore.getState().focusLastSidebarItem(navigableItems)
	})
