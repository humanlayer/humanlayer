import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import type { ProjectSidebarTask } from './derive-project-sidebar'
import { projectSidebarNavigation } from './derive-project-sidebar'
import { projectTaskDisclosure, useProjectTaskDisclosure } from './project-task-disclosure'

// `useProjectSidebarNavigation(containerRef, tasks, standaloneSessions)` as the pieces a component wires together.
// Its reads are the shared ones of `@/components/sidebar-task-tree/useSidebarNavigation.ui`, each a Subscription:
// `expandedTaskIdsStream`, `routeTaskIdStream`, `routeSessionIdStream` and `routeSessionTaskIdStream(routeSessionId)`
// (keyed on the routed session id), plus this file's `manualDisclosureStream`.
//   Subscription.make('manualDisclosure', manualDisclosureStream.pipe(Stream.map((manual) => Message.ChangedManualDisclosure({ manual }))))
// Derived in `view` or `update`: `projectSidebarNavigationOf({ tasks, standaloneSessions, expandedTaskIds, manual,
// routeTaskId, sessionTaskId })`, with `tasks` being what the hook took (`ProjectSidebarTask[]`).
// `focusNext(navigableItems)`, `focusPrev`, `jumpFirst`, `jumpLast` and the scroll mount `ScrollToFocusedSidebarItem`
// (the hook's `useMountEffect`) are the shared ones of `useSidebarNavigation.ui` too.

// `useProjectTaskDisclosure((state) => state.manual)`.
export const manualDisclosureStream: Stream.Stream<Record<string, boolean>> = zustandStream(
	useProjectTaskDisclosure,
	(state) => state.manual,
)

export interface ProjectSidebarNavigationInput {
	readonly tasks: ProjectSidebarTask[]
	readonly standaloneSessions: ReadonlyArray<SidebarSession>
	readonly expandedTaskIds: string[]
	readonly manual: Record<string, boolean>
	readonly routeTaskId: string | undefined
	// What `routeSessionTaskIdStream` reported.
	readonly sessionTaskId: string | null | undefined
}

// The hook's `tasks` (visible), `selectedTaskId`, `effectiveExpandedTaskIds` and `navigableItems`.
export const projectSidebarNavigationOf = (input: ProjectSidebarNavigationInput) => {
	const { tasks, standaloneSessions, expandedTaskIds, manual, routeTaskId, sessionTaskId } = input
	const selectedTaskId = routeTaskId ?? sessionTaskId ?? undefined

	const expandedIds = new Set(expandedTaskIds)
	const effectiveExpandedTaskIds: string[] = []
	for (const task of tasks) {
		const open = projectTaskDisclosure(
			task,
			manual[task.id],
			expandedIds.has(task.id) || task.id === sessionTaskId,
		).open
		if (open) {
			effectiveExpandedTaskIds.push(task.id)
		}
	}
	const visibleTasks = tasks.map((task) => ({
		...task,
		sessions: projectTaskDisclosure(task, manual[task.id], false).sessions,
	}))
	const navigableItems = projectSidebarNavigation(
		visibleTasks,
		effectiveExpandedTaskIds,
		standaloneSessions.map((session) => session.id),
	)
	return { tasks: visibleTasks, selectedTaskId, effectiveExpandedTaskIds, navigableItems }
}
