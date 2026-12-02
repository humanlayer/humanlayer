import { hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'

import { archiveTaskWithCleanup } from '@/actions/archiveTaskWithCleanup'
import { ApiBridge, AuthBridge, SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useTerminalStore } from '@/hooks/stores/terminalStore'
import { cleanupPtyForSession } from '@/integrations/desktop/pty'
import { showUndoToast } from '@/utils/undoToast'

import { type SessionActionsUser, sessionActions } from './useSessionActions.ui'
import { buildTaskActions } from './useTaskActions'

export interface ArchiveTaskTarget {
	id: string
	name: string
	ownerUserId?: string | null
	sessionIds: string[]
}

export interface ArchiveSessionTarget {
	id: string
	name: string
	ownerUserId?: string | null
}

// `useArchiveTaskAction()` and `useArchiveSessionAction()` as Command bodies. Each resolves `true` when the caller owns
// the target and the archive ran, `false` when it did nothing: callers keep their own focus movement for `true`.
//   `archiveTaskAction(target)`
//   `archiveSessionAction(user, target)`: `user` is what `useSessionActions()` read from `useUserInfo()` (hold
//   `userInfoStream()` from `./useUserInfo.ui` in the Model).
// `isOwner(target)` is the hook's owner check on its own, for gating a control before the click.

const currentUserId = (): string | undefined => (hasBridge(AuthBridge) ? readBridge(AuthBridge).user?.id : undefined)

export const isOwner = (target: { readonly ownerUserId?: string | null }): boolean => {
	const userId = currentUserId()
	return Boolean(userId) && target.ownerUserId === userId
}

export const archiveTaskAction = (target: ArchiveTaskTarget): Effect.Effect<boolean> =>
	Effect.suspend(() => {
		if (!isOwner(target)) {
			return Effect.succeed(false)
		}
		const sync = readBridge(SyncBridge)
		const syncInternal = readBridge(SyncInternalBridge)
		if (sync === null || syncInternal === null) {
			return Effect.die(new Error('useTaskActions must be used within a SyncProvider'))
		}
		return Effect.sync(() => {
			archiveTaskWithCleanup({
				taskActions: buildTaskActions(sync, syncInternal, readBridge(ApiBridge).client),
				taskId: target.id,
				taskName: target.name,
				archived: true,
				sessionIds: target.sessionIds,
			})
			return true
		})
	})

export const archiveSessionAction = (user: SessionActionsUser, target: ArchiveSessionTarget): Effect.Effect<boolean> =>
	Effect.suspend(() => {
		if (!isOwner(target)) {
			return Effect.succeed(false)
		}
		return Effect.sync(() => {
			const actions = sessionActions(user)
			actions.archiveSession({ sessionId: target.id, archived: true })
			cleanupPtyForSession(target.id)
			useTerminalStore.getState().clearTerminalState(target.id)

			showUndoToast({
				type: 'archive_session',
				entityId: target.id,
				title: 'Session Archived',
				description: target.name,
				onUndo: () => {
					actions.archiveSession({ sessionId: target.id, archived: false })
				},
			})
			return true
		})
	})
