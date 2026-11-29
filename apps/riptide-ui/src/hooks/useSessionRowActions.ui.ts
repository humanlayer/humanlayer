import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, type Stream } from 'effect'
import { toast } from 'sonner'

import type { TableSession } from '@/components/session-table/types'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useTerminalStore } from '@/hooks/stores/terminalStore'
import { cleanupPtyForSession } from '@/integrations/desktop/pty'
import { captureException } from '@/integrations/sentry/sentry'
import { showUndoToast } from '@/utils/undoToast'

import { type SessionActionsUser, sessionActions } from './useSessionActions.ui'

// `useSessionRowActions(sessions)` and `useSessionListFocusNav(sessions)`, as Stream and Command bodies. What the hooks
// read from `useUserInfo()` through `useSessionActions()` is passed in as `user` (hold `userInfoStream()` in the Model),
// and the `sessions` the hook closed over are passed on every call (hold the table's rows in the Model).
//   - `editingSessionIdStream()` is the hook's `editingSessionId`; `setEditingSessionId(id)` is its setter, and the
//     hook's `handleStartEdit(session)` is `setEditingSessionId(session.id)`.
//   - The bypass confirmation dialog's state (`bypassDialogOpen`, `bypassSessionIds`) is Model state: `bypassSessionCount`
//     is `bypassSessionIds.length`. `requestBypassPermissions*` resolve `true` when the dialog must open (set
//     `bypassSessionIds: [sessionId]` and `bypassDialogOpen: true` first), `false` when bypass was switched off with no
//     confirmation. On confirm, close the dialog and clear the ids in `update`, then run `confirmBypassPermissions`.
//   - `handleBlurSession` did nothing and has no port.

export const editingSessionIdStream = (): Stream.Stream<string | null> =>
	zustandStream(useFocusStore, (state) => state.editingSessionId)

export const readEditingSessionId = (): string | null => useFocusStore.getState().editingSessionId

export const setEditingSessionId = (id: string | null): Effect.Effect<void> =>
	Effect.sync(() => {
		useFocusStore.getState().setEditingSessionId(id)
	})

// Mouse focus is ignored until the mouse has actually moved, so hover can't steal focus during keyboard navigation.
export const focusSessionOnMouse = (sessionId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		if (useFocusStore.getState().focusSource !== 'mouse') {
			return
		}
		useFocusStore.getState().setFocusedSessionId(sessionId, 'mouse')
	})

export const activateSession = (sessionId: string): Effect.Effect<void> =>
	navigate({ to: '/sessions/$sessionId', params: { sessionId } })

export const activateDraft = (session: Pick<TableSession, 'id' | 'taskId'>): Effect.Effect<void> =>
	navigate({ to: '/sessions/draft', search: { draftId: session.id, taskId: session.taskId } })

export const saveSessionTitle = (user: SessionActionsUser, sessionId: string, newTitle: string): Effect.Effect<void> =>
	Effect.sync(() => {
		useFocusStore.getState().setEditingSessionId(null)
		const transaction = sessionActions(user).updateSessionTitle({ sessionId, title: newTitle })
		void transaction.isPersisted.promise.catch((error: unknown) => {
			toast.error('Failed to update title')
			captureException(error, { extra: { action: 'updateSessionTitle', sessionId } })
		})
	})

export const archiveOrDiscardSession = (
	user: SessionActionsUser,
	sessions: readonly TableSession[],
	session: TableSession,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const actions = sessionActions(user)
		const isArchived = session.archived ?? false
		const newArchivedState = !isArchived
		const sessionTitle = session.title || session.summary || 'Untitled Session'

		actions.archiveSession({ sessionId: session.id, archived: newArchivedState })

		// Session-scoped terminals die with the session; task terminals survive
		if (newArchivedState && !session.taskId) {
			cleanupPtyForSession(session.id)
			useTerminalStore.getState().clearTerminalState(session.id)
		}

		showUndoToast({
			type: newArchivedState ? 'archive_session' : 'unarchive_session',
			entityId: session.id,
			title: newArchivedState ? 'Session Archived' : 'Session Un-archived',
			description: sessionTitle,
			onUndo: () => {
				actions.archiveSession({ sessionId: session.id, archived: !newArchivedState })
			},
		})

		// Move focus to next/previous session
		const currentFocusedId = useFocusStore.getState().focusedSessionId
		if (currentFocusedId === session.id) {
			const currentIndex = sessions.findIndex((candidate) => candidate.id === session.id)
			const nextSession = sessions[currentIndex + 1] || sessions[currentIndex - 1]
			useFocusStore.getState().setFocusedSessionId(nextSession?.id ?? null, 'keyboard')
		}
	})

// SessionTable's onArchive/onDiscard pass ids; this resolves them to the session row.
export const archiveOrDiscardSessionById = (
	user: SessionActionsUser,
	sessions: readonly TableSession[],
	sessionId: string,
): Effect.Effect<void> => {
	const session = sessions.find((candidate) => candidate.id === sessionId)
	return session ? archiveOrDiscardSession(user, sessions, session) : Effect.void
}

// Disabling bypass needs no confirmation: it is silent on success, as the web UI was.
const disableBypassPermissions = (user: SessionActionsUser, sessionId: string): void => {
	const transaction = sessionActions(user).updateSessionPermissions({ sessionId, permissionsMode: 'default' })
	void transaction.isPersisted.promise.catch((error: unknown) => {
		toast.error('Failed to disable bypass permissions')
		captureException(error, { extra: { action: 'updateSessionPermissions', sessionId } })
	})
}

// `handleOpenBypassSessionDialog(session)`: `true` when the confirmation dialog must open for the session.
export const requestBypassPermissions = (user: SessionActionsUser, session: TableSession): Effect.Effect<boolean> =>
	Effect.sync(() => {
		if (session.dangerouslySkipPermissions) {
			disableBypassPermissions(user, session.id)
			return false
		}
		return true
	})

// `handleBypassPermissions(sessionId)`: `false` when the session is not in `sessions`.
export const requestBypassPermissionsById = (
	user: SessionActionsUser,
	sessions: readonly TableSession[],
	sessionId: string,
): Effect.Effect<boolean> => {
	const session = sessions.find((candidate) => candidate.id === sessionId)
	return session ? requestBypassPermissions(user, session) : Effect.succeed(false)
}

// `handleBypassConfirm(timeoutMinutes)`: the timeout was ignored (no timeout support), so it has no parameter.
export const confirmBypassPermissions = (
	user: SessionActionsUser,
	sessionIds: readonly string[],
): Effect.Effect<void> =>
	Effect.sync(() => {
		const actions = sessionActions(user)
		const transactions = sessionIds.map((sessionId) =>
			actions.updateSessionPermissions({ sessionId, permissionsMode: 'bypass' }),
		)
		// Visual feedback is the red ShieldOff icons
		void Promise.all(transactions.map((transaction) => transaction.isPersisted.promise)).catch((error: unknown) => {
			toast.error('Failed to enable bypass permissions')
			captureException(error, { extra: { action: 'updateSessionPermissions' } })
		})
	})

export const toggleAutoAcceptEdits = (
	user: SessionActionsUser,
	sessions: readonly TableSession[],
	sessionId: string,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const session = sessions.find((candidate) => candidate.id === sessionId)
		if (!session) {
			return
		}
		const permissionsMode = session.autoAcceptEdits ? 'default' : 'accept_edits'
		const transaction = sessionActions(user).updateSessionPermissions({ sessionId, permissionsMode })
		// Visual feedback is the yellow double-arrow icons; only handle errors
		void transaction.isPersisted.promise.catch((error: unknown) => {
			toast.error('Failed to update auto-accept settings')
			captureException(error, { extra: { action: 'updateSessionPermissions', sessionId } })
		})
	})

// Focus the session and preload its route so Enter feels instant.
const focusAndPreload = (sessionId: string): void => {
	useFocusStore.getState().setFocusedSessionId(sessionId, 'keyboard')
	void readRouter().preloadRoute({ to: '/sessions/$sessionId', params: { sessionId } })
}

export const focusNextSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.sync(() => {
		if (sessions.length === 0) {
			return
		}
		const focusedId = useFocusStore.getState().focusedSessionId
		const currentIndex = sessions.findIndex((session) => session.id === focusedId)
		const nextIndex = currentIndex >= sessions.length - 1 ? 0 : currentIndex + 1
		const nextSession = sessions[nextIndex]
		if (nextSession === undefined) {
			return
		}
		focusAndPreload(nextSession.id)
	})

export const focusPreviousSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.sync(() => {
		if (sessions.length === 0) {
			return
		}
		const focusedId = useFocusStore.getState().focusedSessionId
		const currentIndex = sessions.findIndex((session) => session.id === focusedId)
		const previousIndex = currentIndex <= 0 ? sessions.length - 1 : currentIndex - 1
		const previousSession = sessions[previousIndex]
		if (previousSession === undefined) {
			return
		}
		focusAndPreload(previousSession.id)
	})

export const focusFirstSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.sync(() => {
		const firstSession = sessions[0]
		if (firstSession !== undefined) {
			focusAndPreload(firstSession.id)
		}
	})

export const focusLastSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.sync(() => {
		const lastSession = sessions[sessions.length - 1]
		if (lastSession !== undefined) {
			focusAndPreload(lastSession.id)
		}
	})
