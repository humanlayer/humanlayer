import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'
import { toast } from 'sonner'

import { useApprovalStore } from '@/hooks/stores/approvalStore'
import { approve, approveWithSuggestions, deny } from '@/hooks/useApprovalActions.ui'

// `useEventRowApprovalHandlers(event)`, split by what it read. The store is the one source of truth: hold each field in
// the Model from its Stream, and run the handlers below as Command bodies (they never fail).
//   Subscription.make('approving', approvingApprovalIdStream().pipe(Stream.map(ChangedApprovingApprovalId)))
//   Subscription.make('denying', denyingApprovalStream().pipe(Stream.map(ChangedDenyingApproval)))
//   Subscription.make('denyFeedback', denyFeedbackTextStream().pipe(Stream.map(ChangedDenyFeedbackText)))

// `approvingApprovalId` (schema: `Schema.NullOr(Schema.String)`).
export const approvingApprovalIdStream = (): Stream.Stream<string | null> =>
	zustandStream(useApprovalStore, (state) => state.approvingApprovalId)

// `denyingApproval` (schema: `opaque<{ id: string; toolName: string } | null>()`).
export const denyingApprovalStream = () => zustandStream(useApprovalStore, (state) => state.denyingApproval)

// `denyFeedbackText` (schema: `Schema.NullOr(Schema.String)`).
export const denyFeedbackTextStream = (): Stream.Stream<string | null> =>
	zustandStream(useApprovalStore, (state) => state.denyFeedbackText)

const setApprovingApprovalId = (approvalId: string | null) =>
	Effect.sync(() => {
		useApprovalStore.getState().setApprovingApprovalId(approvalId)
	})

// Any failure of the approval, a rejected transaction or a missing sync context, is the same toast the hook showed.
const toastFailure = (message: string) => () =>
	Effect.sync(() => {
		toast.error(message)
	})

// `handleApprove(approvalId)`.
export const approveEventApproval = (approvalId: string): Effect.Effect<void> =>
	setApprovingApprovalId(approvalId).pipe(
		Effect.andThen(approve(approvalId)),
		Effect.catch(toastFailure('Failed to approve')),
		Effect.catchDefect(toastFailure('Failed to approve')),
		Effect.ensuring(setApprovingApprovalId(null)),
	)

// `handleApproveWithSuggestions(approvalId, applied)`.
export const approveEventApprovalWithSuggestions = (
	approvalId: string,
	applied: PermissionUpdate[],
): Effect.Effect<void> =>
	setApprovingApprovalId(approvalId).pipe(
		Effect.andThen(approveWithSuggestions(approvalId, applied)),
		Effect.catch(toastFailure('Failed to approve')),
		Effect.catchDefect(toastFailure('Failed to approve')),
		Effect.ensuring(setApprovingApprovalId(null)),
	)

// `cancelDeny`.
export const cancelEventApprovalDeny = (): Effect.Effect<void> =>
	Effect.sync(() => {
		useApprovalStore.getState().cancelDeny()
	})

// `handleDeny(approvalId, reason)`.
export const denyEventApproval = (approvalId: string, reason: string): Effect.Effect<void> =>
	deny(approvalId, reason).pipe(
		Effect.catch(toastFailure('Failed to deny')),
		Effect.catchDefect(toastFailure('Failed to deny')),
		Effect.ensuring(cancelEventApprovalDeny()),
	)

// `handleStartDeny()`: does nothing for an event with no approval.
export const startEventApprovalDeny = (
	event: Pick<ConversationEvent, 'approvalId' | 'toolName'> | null,
): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!event?.approvalId) {
			return
		}
		useApprovalStore.getState().startDeny(event.approvalId, event.toolName || 'Unknown')
	})

// `handleSubmitDeny()`: reads the store when it runs, as the hook's closure read the render's values.
export const submitEventApprovalDeny = (): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { denyingApproval, denyFeedbackText } = useApprovalStore.getState()
		if (!denyingApproval || !denyFeedbackText?.trim()) {
			return Effect.void
		}
		return denyEventApproval(denyingApproval.id, denyFeedbackText.trim())
	})
