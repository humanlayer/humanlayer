import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Effect } from 'effect'

import { useApprovalStore } from '@/hooks/stores/approvalStore'
import type { ModelType } from '@/hooks/stores/settingsStore'
import type { ResponseEditorSubmission } from '@/hooks/use-response-editor-content-port'

export interface SessionSubmitParams {
	text: string
	sharedSubmission?: ResponseEditorSubmission
	model: ModelType
	permissionsMode: 'default' | 'accept_edits' | 'bypass' | 'auto'
}

// `useSessionSubmitWithApprovalCheck({...})(params)` as an Effect for a Command body. Pending approvals enter denying
// mode instead of submitting; otherwise `handleContinueSubmit(params)` runs (the owner's own submit Effect).
export const submitWithApprovalCheck = (input: {
	readonly events: readonly ConversationEvent[]
	readonly hasPendingApprovals: boolean
	readonly setFocusedEventId: (id: string, source: 'mouse' | 'keyboard') => void
	readonly handleContinueSubmit: (params: SessionSubmitParams) => Effect.Effect<void>
	readonly params: SessionSubmitParams
}): Effect.Effect<void> => {
	const { events, hasPendingApprovals, setFocusedEventId, handleContinueSubmit, params } = input
	if (!hasPendingApprovals) {
		return handleContinueSubmit(params)
	}
	return Effect.sync(() => {
		const oldestApproval = events.find((event) => event.approvalStatus === 'pending' && event.approvalId)
		if (oldestApproval?.approvalId) {
			useApprovalStore.getState().startDeny(oldestApproval.approvalId, oldestApproval.toolName || 'Unknown')
			setFocusedEventId(oldestApproval.id, 'keyboard')
		}
		if (params.sharedSubmission) {
			useApprovalStore.getState().setDenyContent({
				type: 'doc',
				content: params.text.split('\n').map((line) => ({
					type: 'paragraph',
					content: line ? [{ type: 'text', text: line }] : [],
				})),
			})
		}
	})
}
