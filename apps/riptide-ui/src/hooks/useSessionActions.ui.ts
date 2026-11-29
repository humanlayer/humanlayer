import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect } from 'effect'

import { createSessionActions, createSessionV2Actions, type OptimisticLaunchSessionParams } from '@/actions/sessions'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'

import { guardProjectSessionLaunch } from './useRepositorySourceLaunchGuard.ui'
import type { UserInfoState } from './useUserInfo.ui'

// `useSessionActions()`, as plain functions for Command bodies. What the hook read from `useUserInfo()` is passed in
// (hold `userInfoStream()` in the Model).
//   - `sessionActions(user)` is the hook's `actions`: `Effect.sync(() => sessionActions(user).updateSessionTitle(...))`.
//   - `launchProjectSession(user, params)` is the hook's `launchProjectSession`. It resolves `Launched` or
//     `NeedsSources`: see `useRepositorySourceLaunchGuard.ui` for the dialog (`repositorySourceSetupDialog`) and how
//     `Saved` runs the guard again. The hook's `repositorySourceSetupDialog` is that view function.

export type SessionActionsUser = Pick<UserInfoState, 'dbOrganizationId' | 'userId'>

export const sessionActions = (user: SessionActionsUser) => {
	const sync = readBridge(SyncBridge)
	const syncInternal = readBridge(SyncInternalBridge)
	if (sync === null) {
		throw new Error('useSync must be used within a SyncProvider')
	}
	if (syncInternal === null) {
		throw new Error('useSyncInternal must be used within a SyncProvider')
	}
	const { sessionsCollection, eventsCollection, tasksCollection, queuedMessagesCollection } = sync
	const { confirmTx } = syncInternal
	const { client } = readApi()
	const userId = user.userId ?? ''
	const organizationId = user.dbOrganizationId ?? ''

	return {
		...createSessionActions(
			sessionsCollection,
			{
				sessions: {
					update: (input) => client.sessions.update(input),
					continue: (input) => client.sessions.continue(input),
					interrupt: (input) => client.sessions.interrupt(input),
				},
			},
			userId,
			organizationId,
			eventsCollection,
			tasksCollection,
			{
				launch: (input) => client.sessions.launch(input),
				create: (input) => client.sessions.create(input),
				fork: (input) => client.sessions.v2.fork(input),
				handoff: (input) => client.sessions.handoff(input, { context: { silent: true } }),
				createV2: (input) => client.sessions.v2.create(input),
			},
			confirmTx.sessions,
		),
		...createSessionV2Actions(
			sessionsCollection,
			eventsCollection,
			queuedMessagesCollection,
			{
				continue: (input) => client.sessions.v2.continue(input),
				updateQueuedMessage: (input) => client.sessions.queuedMessages.update(input),
				deleteQueuedMessage: (input) => client.sessions.queuedMessages.delete(input),
				requestSendQueuedMessageNow: (input) => client.sessions.queuedMessages.sendNow(input),
			},
			userId,
			organizationId,
			confirmTx.sessions,
			confirmTx.queuedMessages,
		),
	}
}

// Project-backed creation entry point. The launch fails with the Error the optimistic transaction rejected with (an ORPCError stays itself, so `isRepositorySourcesRequiredError` sees it).
export const launchProjectSession = (
	user: SessionActionsUser,
	params: OptimisticLaunchSessionParams & { taskId: string; workspaceId: string },
) =>
	guardProjectSessionLaunch<Error>({
		taskId: params.taskId,
		hostId: params.hostId,
		launch: Effect.promise(async (): Promise<Error | null> => {
			try {
				const transaction = sessionActions(user).launchSession(params)
				await transaction.isPersisted.promise
				return null
			} catch (error) {
				return error instanceof Error ? error : new Error(String(error))
			}
		}).pipe(Effect.flatMap((rejection) => (rejection === null ? Effect.void : Effect.fail(rejection)))),
	})
