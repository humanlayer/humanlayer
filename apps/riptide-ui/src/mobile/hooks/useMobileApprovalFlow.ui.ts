import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, type Stream } from 'effect'
import { toast } from 'sonner'

import { useApprovalStore } from '@/hooks/stores/approvalStore'
import { approve, approveWithSuggestions, deny } from '@/hooks/useApprovalActions.ui'

// `useMobileApprovalFlow({ events })` as a stream, one pure function and Command bodies. The page's Model holds
// `approvingApprovalId: Schema.NullOr(Schema.String)` and `denyingApproval: opaque<DenyingApproval | null>()`.
//   Subscription.make('denying-approval', denyingApprovalStream().pipe(Stream.map((denyingApproval) => Message.ChangedDenyingApproval({ denyingApproval }))))
// A tap on Approve / Approve with suggestions sets `approvingApprovalId` in `update`, then runs the Command body; the body's
// result message (`Completed...({ approvalId })`) sets it back with `clearedApprovingApprovalId(current, approvalId)`.
// A failure is toasted inside the body, so the Command has nothing to fail with.
export const denyingApprovalStream = () => zustandStream(useApprovalStore, (state) => state.denyingApproval)

export type DenyingApproval = Stream.Success<ReturnType<typeof denyingApprovalStream>>

// The hook's `setApprovingApprovalId((current) => (current === approvalId ? null : current))`.
export const clearedApprovingApprovalId = (current: string | null, approvalId: string): string | null =>
	current === approvalId ? null : current

// `handleApprove(approvalId)`.
export const approveMobileApproval = (approvalId: string): Effect.Effect<void> =>
	approve(approvalId).pipe(Effect.catchCause(() => Effect.sync(() => toast.error('Failed to approve'))))

// `handleApproveWithSuggestions(approvalId, appliedSuggestions)`: setMode suggestions are stripped before sending.
export const approveMobileApprovalWithSuggestions = (
	approvalId: string,
	appliedSuggestions: PermissionUpdate[],
): Effect.Effect<void> =>
	approveWithSuggestions(approvalId, appliedSuggestions).pipe(
		Effect.catchCause(() => Effect.sync(() => toast.error('Failed to approve'))),
	)

// `handleDeny(approvalId)` (the hook's `handleStartDeny`): enters deny mode, which the composer picks up through the store.
export const startMobileDeny = (approvalId: string, events: readonly ConversationEvent[]): Effect.Effect<void> =>
	Effect.sync(() => {
		const event = events.find((e) => e.approvalId === approvalId)
		useApprovalStore.getState().startDeny(approvalId, event?.toolName || 'Unknown')
	})

// `handleDenyCancel()`.
export const cancelMobileDeny = (): Effect.Effect<void> =>
	Effect.sync(() => {
		useApprovalStore.getState().cancelDeny()
	})

// `handleDenySubmit(message)`: resolves the approval with the composed feedback (empty allowed).
export const submitMobileDeny = (message: string): Effect.Effect<void> =>
	Effect.suspend(() => {
		const current = useApprovalStore.getState().denyingApproval
		if (!current) {
			return Effect.void
		}
		// Dismiss composer deny mode immediately.
		useApprovalStore.getState().cancelDeny()
		return deny(current.id, message).pipe(Effect.catchCause(() => Effect.sync(() => toast.error('Failed to deny'))))
	})
