import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Data, Effect } from 'effect'

import { createApprovalActions } from '@/actions/approvals'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'

// Approval resolution can be initiated by several independently mounted surfaces (row controls, hotkeys, desktop
// composer, and mobile). Keep the guard at module scope so those callers cannot resolve the same approval concurrently.
export const resolvingApprovalIds = new Set<string>()

// The hook's `resolveOnce`.
export class ApprovalNotPersistedError extends Data.TaggedError('ApprovalNotPersistedError')<{
	readonly cause: unknown
}> {}

const resolveOnce = (
	approvalId: string,
	decision: 'approve' | 'deny',
	options?: { comment?: string; appliedSuggestions?: PermissionUpdate[] },
): Effect.Effect<void, ApprovalNotPersistedError> =>
	Effect.suspend(() => {
		if (resolvingApprovalIds.has(approvalId)) {
			return Effect.void
		}
		resolvingApprovalIds.add(approvalId)
		const sync = readBridge(SyncBridge)
		const syncInternal = readBridge(SyncInternalBridge)
		if (sync === null || syncInternal === null) {
			resolvingApprovalIds.delete(approvalId)
			return Effect.die(new Error('useApprovalActions must be used within a SyncProvider'))
		}
		const approvalActions = createApprovalActions(
			// SAFETY: the same cast the hook made: the electric and query collections share the write surface.
			sync.approvalsCollection as Parameters<typeof createApprovalActions>[0],
			readApi().client,
			syncInternal.confirmTx.approvals,
		)
		return Effect.tryPromise({
			try: () =>
				approvalActions.resolveApproval({
					approvalId,
					decision,
					comment: options?.comment,
					appliedSuggestions: options?.appliedSuggestions,
				}).isPersisted.promise,
			catch: (cause) => new ApprovalNotPersistedError({ cause }),
		}).pipe(Effect.asVoid, Effect.ensuring(Effect.sync(() => resolvingApprovalIds.delete(approvalId))))
	})

// `useApprovalActions()`, as Command bodies. A second resolve of an approval already in flight does nothing; a
// transaction that fails to persist fails the Effect, as the hook's promise rejected.
export const approve = (approvalId: string) => resolveOnce(approvalId, 'approve')

export const approveWithSuggestions = (approvalId: string, suggestions: PermissionUpdate[]) =>
	resolveOnce(approvalId, 'approve', {
		appliedSuggestions: suggestions.filter((suggestion) => suggestion.type !== 'setMode'),
	})

export const deny = (approvalId: string, comment: string) => resolveOnce(approvalId, 'deny', { comment })
