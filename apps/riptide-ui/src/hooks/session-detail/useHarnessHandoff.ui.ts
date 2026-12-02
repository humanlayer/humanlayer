import { AGENT_LABELS, launcherProviderForAgent } from '@humanlayer/ui/constants/agents'
import { getModelOptionsForAgentProvider } from '@humanlayer/ui/constants/models'
import { Effect } from 'effect'
import { toast } from 'sonner'
import { uuidv7 } from 'uuidv7'

import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import { navigate } from '@/effect-ui/router.ui'
import { type SessionActionsUser, sessionActions } from '@/hooks/useSessionActions.ui'
import { handoffBlockedReason, handoffTarget, handoffTitle, type HandoffTarget } from '@/lib/harness-handoff'

export function agentDisplayName(agent: string): string {
	return AGENT_LABELS[agent as HandoffTarget] ?? agent
}

// `useHarnessHandoff()`, split by what it derived and what it did. The dialog's `isOpen` and `pending` are Model state:
//   - `harnessHandoffOf(...)` is everything the hook derived from the session detail (`useSessionDetail()`, passed in as
//     props: `session`, `canManageSession`, `host`). Call it in `view` and `update`.
//   - `open` is `isOpen: true`, and `close` is `isOpen: false` unless `pending`.
//   - `confirm(input)` is guarded in `update` (`session && target && !pending`): set `pending: true`, then run
//     `handoffSessionToTarget(user, ...)` (`user` is what `useSessionActions()` read from `useUserInfo()`: hold
//     `userInfoStream()` in the Model). It resolves the new session's id once the server persisted it, or `null` after
//     toasting the failure. On an id, set `isOpen: false` and run `openHandedOffSession(id)`; either way set
//     `pending: false`.

export interface HarnessHandoffSource {
	readonly session: SessionDetailContextValue['session'] | null
	readonly canManageSession: boolean
	readonly host: Pick<SessionDetailContextValue['host'], 'isHostOffline' | 'isHostStarting'>
}

export interface HarnessHandoffState {
	readonly visible: boolean
	readonly blockedReason: string | null
	readonly target: HandoffTarget | null
	readonly targetLabel: string
	readonly modelOptions: ReturnType<typeof getModelOptionsForAgentProvider>
}

export const harnessHandoffOf = ({ session, canManageSession, host }: HarnessHandoffSource): HarnessHandoffState => {
	const target = session ? handoffTarget(session) : null
	const hostDisconnected = host.isHostOffline || host.isHostStarting
	const blockedReason = session ? handoffBlockedReason(session, canManageSession, hostDisconnected) : null
	const modelOptions = target
		? getModelOptionsForAgentProvider({ agent: target, provider: launcherProviderForAgent(target) })
		: []
	return {
		visible: !!session && !!target && canManageSession,
		blockedReason,
		target,
		targetLabel: target ? AGENT_LABELS[target] : '',
		modelOptions,
	}
}

export interface HarnessHandoffRequest {
	readonly sessionId: string
	readonly session: SessionDetailContextValue['session']
	readonly target: HandoffTarget
	readonly model: string
	readonly includeToolCalls: boolean
}

// Creates a new session seeded with the transcript, optimistically, and resolves its id once the server persisted it.
export const handoffSessionToTarget = (
	user: SessionActionsUser,
	{ sessionId, session, target, model, includeToolCalls }: HarnessHandoffRequest,
): Effect.Effect<string | null> =>
	Effect.suspend(() => {
		const newSessionId = uuidv7()
		return Effect.tryPromise(async () => {
			const transaction = sessionActions(user).handoffSession({
				id: newSessionId,
				eventId: uuidv7(),
				sourceSessionId: sessionId,
				codingAgent: target,
				provider: launcherProviderForAgent(target),
				model,
				includeToolCalls,
				title: handoffTitle(session.title, AGENT_LABELS[target]),
				placeholderContent: `Handed off from ${agentDisplayName(session.coding_agent)}…`,
				sourceSession: {
					task_id: session.task_id,
					working_directory: session.working_directory,
					host_id: session.host_id,
					coding_agent: session.coding_agent,
					provider: session.provider,
					model: session.model,
					// SAFETY: the column holds a string, and the database only writes these three modes.
					permissions_mode: session.permissions_mode as 'default' | 'accept_edits' | 'bypass',
					resource_owner_user_id: session.resource_owner_user_id,
				},
			})
			await transaction.isPersisted.promise
			return newSessionId
		}).pipe(
			Effect.matchEffect({
				onSuccess: (id) => Effect.succeed<string | null>(id),
				onFailure: () =>
					Effect.sync((): string | null => {
						toast.error('Could not hand off the session')
						return null
					}),
			}),
		)
	})

export const openHandedOffSession = (sessionId: string): Effect.Effect<void> =>
	navigate({ to: '/sessions/$sessionId', params: { sessionId } })
