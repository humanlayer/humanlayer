import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { readRouter } from '@/effect-ui/router.ui'

import { useFocusStore } from './stores/focusStore'
import { useSidebarStore } from './stores/sidebarStore'

// The callback `useFocusSidebarFromRoute()` returned, for a Command body: focuses the left nav and seeds the focused
// sidebar item from the current route, reading the router and the session's `task_id` at the moment it runs.
export const focusSidebarFromRoute: Effect.Effect<void> = Effect.sync(() => {
	const sync = readBridge(SyncBridge)
	if (sync === null) {
		throw new Error('focusSidebarFromRoute must be used within a SyncProvider')
	}
	const { focusSidebar, setFocusedSidebarItem } = useFocusStore.getState()
	const { expandTask } = useSidebarStore.getState()

	// Always establish area focus, even if we can't resolve a route item below.
	focusSidebar()

	const matches = readRouter().state.matches
	// SAFETY: the matched route's params carry its path params as strings.
	const sessionId = matches.find((m) => m.routeId === '/_app/sessions/$sessionId')?.params.sessionId as
		| string
		| undefined
	// SAFETY: as above.
	const taskId = matches.find((m) => m.routeId === '/_app/tasks/$taskId')?.params.taskId as string | undefined

	if (sessionId) {
		const sessionTaskId = sync.sessionsCollection.state.get(sessionId)?.task_id
		if (sessionTaskId) {
			setFocusedSidebarItem({ type: 'session', id: sessionId, taskId: sessionTaskId })
			expandTask(sessionTaskId)
		} else {
			setFocusedSidebarItem({ type: 'standalone-session', id: sessionId })
		}
	} else if (taskId) {
		setFocusedSidebarItem({ type: 'task', id: taskId })
		expandTask(taskId)
	}
})
