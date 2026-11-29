import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Stream } from 'effect'
import { toast } from 'sonner'

import type { TableSession } from '@/components/session-table/types'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	archiveAdoptionHotkeyStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { useTerminalStore } from '@/hooks/stores/terminalStore'
import { type SessionActionsUser, sessionActions } from '@/hooks/useSessionActions.ui'
import { captureException } from '@/integrations/sentry/sentry'
import { showUndoToast } from '@/utils/undoToast'

// `useTaskSessionsTable({ taskId, from, sessions })` as plain functions, for the task detail page. What the hook kept in
// React state is the page's: `editingSessionId` is a Model field (`string | null`), `setEditingSessionId(id)` is `$.evolve`,
// and `handleStartEditSession(session)` is `$.evolve({ editingSessionId: session.id })`. `user` is what
// `useSessionActions` read from `useUserInfo()` (`userInfoStream()` in the Model). Every handler below is a Command body.
//
//   handleActivateSession(session)    activateSession(session, from)
//   handleActivateDraft(session)      activateDraft(session, taskId)
//   handleCreateSession()             createSession(taskId)
//   handleArchiveSession(session)     archiveSession(user, sessions, session)
//   handleSaveSessionTitle(id, title) clear `editingSessionId`, then saveSessionTitle(user, taskId, id, title)
//   handleOpenBypassSessionDialog(s)  toggleBypassPermissions(user, taskId, session)
//   shouldIgnoreMouseEvent()          shouldIgnoreMouseEvent()
// The keys are one Subscription, keyed on what the hook's options depended on:
//   enabled && Subscription.make('task-sessions-hotkeys', [hasFocusedSession, archiveBinding], ([hasFocus, binding]) =>
//     taskSessionsHotkeyStream({ hasFocus, archiveBinding: binding }).pipe(Stream.map(PressedTaskSessionsKey)))
// with `enabled` from `taskSessionsKeysEnabledStream()` (true unless the artifact pane owns the navigation keys),
// `hasFocusedSession` from `hasFocusedSessionStream()` and `archiveBinding` from `archiveBindingStream()` in
// `useArchiveHotkey.ui`. Each press is a `TaskSessionsHotkeyPress` the page's `update` switches on:
//   FocusNext, FocusPrevious, FocusFirst, FocusLast  -> focusNextSession(sessions), focusPreviousSession(sessions), ...
//   ActivateFocused -> activateFocusedSession({ sessions, taskId, from });  ArchiveFocused -> archiveFocusedSession(user, sessions)
//   ArchiveAdoption -> `showArchiveAdoptionToastEffect` from `useArchiveHotkey.ui`

export type TaskSessionsFrom = 'archive-tasks' | undefined

const SCOPES = [HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL]

// Mouse protection - ignore mouse events until mouse has moved. Reads the store directly to avoid subscription overhead.
export const shouldIgnoreMouseEvent = (): boolean => useFocusStore.getState().focusSource !== 'mouse'

// Both register under the ARTIFACT_PANEL scope, so the focused area decides which one gets j/k.
export const taskSessionsKeysEnabledStream = (): Stream.Stream<boolean> =>
	zustandStream(useFocusStore, (state) => state.focusedArea !== 'RIGHT_PANE')

export const hasFocusedSessionStream = (): Stream.Stream<boolean> =>
	zustandStream(useFocusStore, (state) => state.focusedSessionId !== null)

export const activateSession = (session: TableSession, from: TaskSessionsFrom): Effect.Effect<void> =>
	navigate({
		to: '/sessions/$sessionId',
		params: { sessionId: session.id },
		// Preserve archive flow context so Esc can navigate back through history
		search: from === 'archive-tasks' ? { from: 'archive-tasks' } : undefined,
	})

export const activateDraft = (session: TableSession, taskId: string): Effect.Effect<void> =>
	navigate({ to: '/sessions/draft', search: { draftId: session.id, taskId } })

export const createSession = (taskId: string): Effect.Effect<void> =>
	navigate({ to: '/sessions/draft', search: { taskId } })

// Focus a session via keyboard and preload its route for instant activation.
const focusAndPreload = (sessionId: string): Effect.Effect<void> =>
	Effect.sync(() => {
		useFocusStore.getState().setFocusedSessionId(sessionId, 'keyboard')
		void readRouter().preloadRoute({ to: '/sessions/$sessionId', params: { sessionId } })
	})

const focusSession = (session: TableSession | undefined): Effect.Effect<void> =>
	session === undefined ? Effect.void : focusAndPreload(session.id)

// Focus next session, wrapping; starts at the first when nothing is focused.
export const focusNextSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.suspend(() => {
		if (sessions.length === 0) {
			return Effect.void
		}
		const focusedSessionId = useFocusStore.getState().focusedSessionId
		const currentIndex = sessions.findIndex((session) => session.id === focusedSessionId)
		return focusSession(sessions[currentIndex >= sessions.length - 1 ? 0 : currentIndex + 1])
	})

// Focus previous session, wrapping; starts at the last when nothing is focused.
export const focusPreviousSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.suspend(() => {
		if (sessions.length === 0) {
			return Effect.void
		}
		const focusedSessionId = useFocusStore.getState().focusedSessionId
		const currentIndex = sessions.findIndex((session) => session.id === focusedSessionId)
		return focusSession(sessions[currentIndex <= 0 ? sessions.length - 1 : currentIndex - 1])
	})

export const focusFirstSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.suspend(() => focusSession(sessions[0]))

export const focusLastSession = (sessions: readonly TableSession[]): Effect.Effect<void> =>
	Effect.suspend(() => focusSession(sessions[sessions.length - 1]))

// The focused session of the list, read when the key is pressed.
const focusedSessionOf = (sessions: readonly TableSession[]): TableSession | null => {
	const focusedSessionId = useFocusStore.getState().focusedSessionId
	return sessions.find((session) => session.id === focusedSessionId) ?? null
}

// Enter: the focused draft or session.
export const activateFocusedSession = (input: {
	readonly sessions: readonly TableSession[]
	readonly taskId: string
	readonly from: TaskSessionsFrom
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const focusedSession = focusedSessionOf(input.sessions)
		if (focusedSession === null) {
			return Effect.void
		}
		return focusedSession.status === 'draft'
			? activateDraft(focusedSession, input.taskId)
			: activateSession(focusedSession, input.from)
	})

// Archive/unarchive focused session with undo toast.
export const archiveSession = (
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

		if (newArchivedState) {
			useTerminalStore.getState().clearTerminalState(session.id)

			// Move focus to next non-archived session
			const currentFocusedId = useFocusStore.getState().focusedSessionId
			if (currentFocusedId === session.id) {
				const activeSessions = sessions.filter((candidate) => !candidate.archived)
				const currentIndex = activeSessions.findIndex((candidate) => candidate.id === session.id)
				const nextSession = activeSessions[currentIndex + 1] || activeSessions[currentIndex - 1]
				useFocusStore.getState().setFocusedSessionId(nextSession?.id ?? null, 'keyboard')
			}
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
	})

// The archive key: the focused session of the list.
export const archiveFocusedSession = (
	user: SessionActionsUser,
	sessions: readonly TableSession[],
): Effect.Effect<void> =>
	Effect.suspend(() => {
		const focusedSession = focusedSessionOf(sessions)
		return focusedSession === null ? Effect.void : archiveSession(user, sessions, focusedSession)
	})

// The optimistic write is not awaited: a failed persist shows the toast and reports the error.
const reportPersistFailure = (
	transaction: { isPersisted: { promise: Promise<unknown> } },
	message: string,
	extra: Readonly<Record<string, unknown>>,
) => {
	void transaction.isPersisted.promise.catch((error) => {
		toast.error(message)
		captureException(error, { extra })
	})
}

export const saveSessionTitle = (
	user: SessionActionsUser,
	taskId: string,
	sessionId: string,
	newTitle: string,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const transaction = sessionActions(user).updateSessionTitle({ sessionId, title: newTitle })
		reportPersistFailure(transaction, 'Failed to update title', {
			action: 'updateSessionTitle',
			sessionId,
			taskId,
		})
	})

// Unlike other pages, the task detail page has no bypass confirmation dialog, so enabling applies directly without a modal.
export const toggleBypassPermissions = (
	user: SessionActionsUser,
	taskId: string,
	session: TableSession,
): Effect.Effect<void> =>
	Effect.sync(() => {
		const enable = !session.dangerouslySkipPermissions
		const transaction = sessionActions(user).updateSessionPermissions({
			sessionId: session.id,
			permissionsMode: enable ? 'bypass' : 'default',
		})
		reportPersistFailure(transaction, `Failed to ${enable ? 'enable' : 'disable'} bypass permissions`, {
			action: 'updateSessionPermissions',
			sessionId: session.id,
			taskId,
		})
	})

export type TaskSessionsHotkeyPress = Data.TaggedEnum<{
	FocusNext: {}
	FocusPrevious: {}
	FocusFirst: {}
	FocusLast: {}
	ActivateFocused: {}
	ArchiveFocused: {}
	ArchiveAdoption: {}
}>

export const TaskSessionsHotkeyPress = Data.taggedEnum<TaskSessionsHotkeyPress>()

// The table's keyboard navigation: j/k and the arrows, g>g and shift+g to jump, Enter to open the focused session, and
// the archive key (with its plain-`e` explanation while `mod+e` is selected). Declare it only while the page's keys are
// enabled; Enter and the archive keys exist only while a session has focus.
export const taskSessionsHotkeyStream = (input: {
	readonly hasFocus: boolean
	readonly archiveBinding: ArchiveKeybinding
}): Stream.Stream<TaskSessionsHotkeyPress> => {
	const navigation = { scopes: SCOPES, area: 'MAIN', enableOnFormTags: false } as const
	const jump = { ...navigation, preventDefault: true } as const
	const presses: Stream.Stream<TaskSessionsHotkeyPress>[] = [
		appHotkeyStream('j, ArrowDown', navigation).pipe(Stream.map(() => TaskSessionsHotkeyPress.FocusNext())),
		appHotkeyStream('k, ArrowUp', navigation).pipe(Stream.map(() => TaskSessionsHotkeyPress.FocusPrevious())),
		appHotkeyStream('g>g', jump).pipe(Stream.map(() => TaskSessionsHotkeyPress.FocusFirst())),
		appHotkeyStream('shift+g', jump).pipe(Stream.map(() => TaskSessionsHotkeyPress.FocusLast())),
	]
	if (input.hasFocus) {
		presses.push(
			appHotkeyStream('enter', { scopes: SCOPES, area: 'MAIN' }).pipe(
				Stream.map(() => TaskSessionsHotkeyPress.ActivateFocused()),
			),
			archiveHotkeyStream(input.archiveBinding, jump).pipe(
				Stream.map(() => TaskSessionsHotkeyPress.ArchiveFocused()),
			),
		)
	}
	if (archiveFallbackEnabled(input.archiveBinding, input.hasFocus)) {
		presses.push(
			archiveAdoptionHotkeyStream(jump).pipe(Stream.map(() => TaskSessionsHotkeyPress.ArchiveAdoption())),
		)
	}
	return Stream.mergeAll(presses, { concurrency: 'unbounded' })
}
