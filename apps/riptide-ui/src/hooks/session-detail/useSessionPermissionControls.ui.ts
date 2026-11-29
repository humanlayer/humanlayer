import type { PermissionsModeNoBypass } from '@humanlayer/ui/constants/permission-modes'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, type Stream } from 'effect'
import { toast } from 'sonner'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { nudgeOpen } from '@/hooks/usePermissionNudge.ui'
import type { useSessionActions } from '@/hooks/useSessionActions'
import { captureException } from '@/integrations/sentry/sentry'

import type { SessionDetailSession } from './useSessionDetailData'

// `useSessionPermissionControls(...)` as plain pieces for the session-detail owner. The Model holds
// `bypassDialogOpen: Schema.Boolean` (false) and the owner keeps `bypassNudgeSilenced` from
//   Subscription.make('bypass-nudge-silenced', bypassNudgeSilencedStream().pipe(Stream.map(ChangedBypassNudgeSilenced)))
// and the session's nudge dismissal from `nudgeDismissedStream(sessionId)` (usePermissionNudge.ui).
// `sessionActions` is the owner's `useSessionActions()` value, passed to the Effects below.

type SessionActions = ReturnType<typeof useSessionActions>

// `bypassNudgeOpen` / `dismissBypassNudge`: the nudge's `nudgeOpen` over this hook's inputs; the dismissal is `dismissNudge(sessionId)`.
export const bypassNudgeOpenOf = (input: {
	readonly session: SessionDetailSession | undefined
	readonly approvals: ReadonlyArray<{ readonly status: string }> | undefined
	readonly silenced: boolean
	readonly dismissed: boolean
}): boolean =>
	nudgeOpen({
		approvals: input.approvals,
		silenced: input.silenced,
		permissionsMode: input.session?.permissions_mode ?? 'default',
		dismissed: input.dismissed,
	})

export const bypassNudgeSilencedStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.bypassNudgeSilenced)

// `setBypassNudgeSilenced`.
export const setBypassNudgeSilenced = (silenced: boolean): Effect.Effect<void> =>
	Effect.sync(() => {
		useSettingsStore.getState().setBypassNudgeSilenced(silenced)
	})

export type BypassToggle = 'ignore' | 'disable' | 'confirm'

// What opt+y does: nothing without a session, switch bypass off at once, or ask first (`confirm`: set `bypassDialogOpen`).
export const bypassToggleOf = (session: SessionDetailSession | undefined): BypassToggle => {
	if (!session) {
		return 'ignore'
	}
	return session.permissions_mode === 'bypass' ? 'disable' : 'confirm'
}

const persistPermissions = (input: {
	readonly sessionActions: SessionActions
	readonly session: SessionDetailSession
	readonly permissionsMode: 'default' | 'bypass' | PermissionsModeNoBypass
	readonly failureMessage: string
}): Effect.Effect<void> =>
	Effect.sync(() => {
		const { sessionActions, session } = input
		const transaction = sessionActions.updateSessionPermissions({
			sessionId: session.id,
			permissionsMode: input.permissionsMode,
		})
		void transaction.isPersisted.promise.catch((error: unknown) => {
			toast.error(input.failureMessage)
			captureException(error, {
				extra: { action: 'updateSessionPermissions', sessionId: session.id, taskId: session.task_id },
			})
		})
	})

// `handleBypassPermissions` when `bypassToggleOf` is `disable`: silent on success, as the web UI was.
export const disableBypassPermissions = (input: {
	readonly sessionActions: SessionActions
	readonly session: SessionDetailSession
}): Effect.Effect<void> =>
	persistPermissions({ ...input, permissionsMode: 'default', failureMessage: 'Failed to disable bypass permissions' })

// `handleBypassConfirm`: the owner closes the dialog in the same `update` (the red ShieldOff icon is the feedback).
export const confirmBypassPermissions = (input: {
	readonly sessionActions: SessionActions
	readonly session: SessionDetailSession
}): Effect.Effect<void> =>
	persistPermissions({ ...input, permissionsMode: 'bypass', failureMessage: 'Failed to enable bypass permissions' })

// `handlePermissionModeChange` (the PermissionModeButton dropdown).
export const changePermissionMode = (input: {
	readonly sessionActions: SessionActions
	readonly session: SessionDetailSession
	readonly mode: PermissionsModeNoBypass
}): Effect.Effect<void> =>
	persistPermissions({
		sessionActions: input.sessionActions,
		session: input.session,
		permissionsMode: input.mode,
		failureMessage: 'Failed to update auto-accept settings',
	})

// `handleAutoAcceptToggle` (opt+a): the mode to request, binary accept_edits and default.
export const autoAcceptToggleModeOf = (session: SessionDetailSession): PermissionsModeNoBypass =>
	// SAFETY: the hook cast the same field; the API stores a permissions mode and bypass is handled apart.
	(session.permissions_mode as PermissionsModeNoBypass) === 'accept_edits' ? 'default' : 'accept_edits'
